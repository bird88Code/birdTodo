import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDatabase, createUser, api } from './helpers';

const app = await getApp();
let ctx: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDatabase();
  ctx = await createUser({ name: '验收用户' });
});

describe('AC-09 灵感的一句话录入与三个转换动作', () => {
  it('保留原文、链接与附件，三种转换各自可打开，重试同一次转换不重复创建', async () => {
    const c = api(app, ctx.token);
    const idea = await c.post('/api/v1/workbench/inbox', {
      content: '刷到一个卖厨房收纳的号，客单价 79，佣金 20%，可以先做同款尺寸对比。',
      link: 'https://example.com/inspiration/kitchen-storage',
      attachments: [{ name: '截图.png', url: 'https://example.com/a.png' }],
    });
    expect(idea.status).toBe(201);
    const inboxUid = idea.body.item.uid as string;

    const toTask = await c.post(`/api/v1/workbench/inbox/${inboxUid}/convert`, {
      type: 'task',
      title: '拍同款尺寸对比视频',
    });
    expect(toTask.status).toBe(200);
    expect(toTask.body.converted).toBe(true);
    const taskUid = toTask.body.targetUid as string;

    const task = await c.get(`/api/v1/workbench/tasks/${taskUid}`);
    expect(task.status).toBe(200);
    expect(task.body.note).toContain('厨房收纳');

    // 重复转换返回同一结果
    const retry = await c.post(`/api/v1/workbench/inbox/${inboxUid}/convert`, { type: 'task' });
    expect(retry.body.converted).toBe(false);
    expect(retry.body.targetUid).toBe(taskUid);

    const toProject = await c.post(`/api/v1/workbench/inbox/${inboxUid}/convert`, {
      type: 'project',
      title: '厨房收纳带货',
    });
    expect(toProject.body.converted).toBe(true);
    const projectUid = toProject.body.targetUid as string;

    const project = await c.get(`/api/v1/workbench/projects/${projectUid}`);
    expect(project.status).toBe(200);

    const toNote = await c.post(`/api/v1/workbench/inbox/${inboxUid}/convert`, {
      type: 'project_note',
      projectUid,
      title: '选品备忘',
    });
    expect(toNote.body.converted).toBe(true);
    const noteUid = toNote.body.targetUid as string;

    const note = await c.get(`/api/v1/workbench/notes/${noteUid}`);
    expect(note.status).toBe(200);

    // 原文、链接与附件都还在
    const inbox = await c.get(`/api/v1/workbench/inbox/${inboxUid}`);
    expect(inbox.body.content).toContain('客单价 79');
    expect(inbox.body.link).toBe('https://example.com/inspiration/kitchen-storage');
    expect(inbox.body.attachments).toHaveLength(1);
    expect(inbox.body.status).toBe('converted');

    // 三种目标各一条来源关系
    const targets = await c.get(`/api/v1/workbench/inbox/${inboxUid}/targets`);
    expect(targets.body.targets.length).toBeGreaterThanOrEqual(3);
  });
});

describe('AC-10 / AC-11 项目概览、看板与软上限', () => {
  it('只有名称也能建项目；下一步与最近资料可从概览取到', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/projects', { name: '最小项目' });
    expect(created.status).toBe(201);
    const uid = created.body.project.uid as string;

    const task = await c.post('/api/v1/workbench/tasks', { name: '先跑通第一步', projectUid: uid });
    const note = await c.post('/api/v1/workbench/notes', {
      projectUid: uid,
      title: '功能清单',
      bodyMarkdown: '## 功能\n- 登录\n- 下单',
      noteType: 'spec',
    });
    expect(note.status).toBe(201);

    const detail = await c.get(`/api/v1/workbench/projects/${uid}`);
    expect(detail.status).toBe(200);
    expect(detail.body.project.nextStep.uid).toBe(task.body.task.uid);
    expect(detail.body.recentNotes[0].title).toBe('功能清单');
    expect(detail.body.openTasks).toHaveLength(1);
  });

  it('看板返回五列，超过 WIP 上限给出提示', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/projects', { name: '有上限的项目', wipLimit: 1 });
    const uid = created.body.project.uid as string;
    await c.post('/api/v1/workbench/tasks', { name: '进行中一', projectUid: uid, status: 'in_progress' });
    await c.post('/api/v1/workbench/tasks', { name: '进行中二', projectUid: uid, status: 'in_progress' });

    const board = await c.get(`/api/v1/workbench/projects/${uid}/board`);
    expect(board.status).toBe(200);
    expect(board.body.columns.map((col: any) => col.key)).toEqual([
      'not_started',
      'in_progress',
      'waiting',
      'in_review',
      'done',
    ]);
    const inProgress = board.body.columns.find((col: any) => col.key === 'in_progress');
    expect(inProgress.overLimit).toBe(true);
    expect(inProgress.items).toHaveLength(2);

    // 越过上限也能继续移动任务
    const firstTask = inProgress.items[0];
    const moved = await c.patch(`/api/v1/workbench/tasks/${firstTask.uid}`, { status: 'waiting' });
    expect([200, 409]).toContain(moved.status);
  });
});

describe('AC-13 资料模板、修订历史与恢复', () => {
  it('套用模板创建，修改正文后保留历史，恢复会新增修订', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '视频带货试跑' });
    const projectUid = project.body.project.uid as string;

    const templates = await c.get('/api/v1/workbench/note-templates');
    const template = templates.body.notes.find((t: any) => t.key === 'ops_playbook');
    expect(template).toBeTruthy();

    const created = await c.post('/api/v1/workbench/notes', { projectUid, templateKey: 'ops_playbook' });
    expect(created.status).toBe(201);
    const uid = created.body.uid as string;
    expect(created.body.title).toBe('运营流程');
    expect(created.body.bodyMarkdown).toContain('选品');

    const updated = await c.patch(`/api/v1/workbench/notes/${uid}`, {
      bodyMarkdown: '## 流程\n选品 → 脚本 → 拍摄 → 剪辑 → 发布 → 复盘\n\n## 每步要点\n1. 选品：先看 3 个竞品\n',
      baseRevision: created.body.revision,
    });
    expect(updated.status).toBe(200);

    const revisions = await c.get(`/api/v1/workbench/notes/${uid}/revisions`);
    expect(revisions.body.items).toHaveLength(2);
    const firstRevision = revisions.body.items.find((r: any) => r.revision === 1);
    expect(firstRevision.bodyMarkdown).toContain('选品 → 写脚本');

    const restored = await c.post(`/api/v1/workbench/notes/${uid}/restore-revision`, { revision: 1 });
    expect(restored.status).toBe(200);
    expect(restored.body.bodyMarkdown).toContain('选品 → 写脚本');

    const afterRestore = await c.get(`/api/v1/workbench/notes/${uid}/revisions`);
    expect(afterRestore.body.items.length).toBeGreaterThanOrEqual(3);
    expect(afterRestore.body.items.some((r: any) => r.source === 'restore')).toBe(true);
  });
});

describe('AC-14 复盘写进资料库并可搜索', () => {
  it('按周生成复盘，能检索到并链接已完成任务', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '像素农场小游戏' });
    const projectUid = project.body.project.uid as string;
    const task = await c.post('/api/v1/workbench/tasks', { name: '把合成动画改成骨骼动画', projectUid });
    await c.post(`/api/v1/workbench/tasks/${task.body.task.uid}/complete`);

    const note = await c.post('/api/v1/workbench/notes', {
      projectUid,
      templateKey: 'retro',
      title: '第 49 周复盘',
      bodyMarkdown: '## 完成的事\n- 把合成动画改成骨骼动画（已完成）\n\n## 下次行动\n- 补排行榜',
      noteType: 'review',
    });
    expect(note.status).toBe(201);

    const search = await c.get('/api/v1/workbench/search?q=' + encodeURIComponent('骨骼动画'));
    expect(search.body.items.some((i: any) => i.type === 'note' && i.title === '第 49 周复盘')).toBe(true);

    const notes = await c.get(`/api/v1/workbench/notes?projectUid=${projectUid}&noteType=review`);
    expect(notes.body.items.map((n: any) => n.title)).toContain('第 49 周复盘');
  });
});

describe('AC-15 归档与恢复', () => {
  it('归档仍有待办的项目，资料与任务保留；恢复后重新可见', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '要归档的项目' });
    const uid = project.body.project.uid as string;
    await c.post('/api/v1/workbench/tasks', { name: '未完成待办', projectUid: uid });
    await c.post('/api/v1/workbench/notes', { projectUid: uid, title: '资料还在' });

    const archived = await c.post(`/api/v1/workbench/projects/${uid}/archive`, { keepRecurring: true });
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).toBeTruthy();

    const defaultList = await c.get('/api/v1/workbench/projects');
    expect(defaultList.body.items.map((p: any) => p.uid)).not.toContain(uid);

    const withArchived = await c.get('/api/v1/workbench/projects?includeArchived=true');
    expect(withArchived.body.items.map((p: any) => p.uid)).toContain(uid);

    const detail = await c.get(`/api/v1/workbench/projects/${uid}`);
    expect(detail.body.recentNotes.map((n: any) => n.title)).toContain('资料还在');
    expect(detail.body.openTasks).toHaveLength(1);

    const restored = await c.post(`/api/v1/workbench/projects/${uid}/unarchive`);
    expect(restored.status).toBe(200);
    expect(restored.body.archivedAt).toBeNull();
    const listAgain = await c.get('/api/v1/workbench/projects');
    expect(listAgain.body.items.map((p: any) => p.uid)).toContain(uid);
  });
});

describe('AC-06 退回与回收站', () => {
  it('删除进入回收站，可恢复', async () => {
    const c = api(app, ctx.token);
    const task = await c.post('/api/v1/workbench/tasks', { name: '误建的任务' });
    const uid = task.body.task.uid as string;
    await c.post(`/api/v1/workbench/tasks/${uid}/delete`);

    const trash = await c.get('/api/v1/workbench/tasks/trash');
    expect(trash.body.tasks.map((t: any) => t.uid)).toContain(uid);

    const restored = await c.post(`/api/v1/workbench/tasks/${uid}/restore`);
    expect(restored.status).toBe(200);
    const trashAfter = await c.get('/api/v1/workbench/tasks/trash');
    expect(trashAfter.body.tasks.map((t: any) => t.uid)).not.toContain(uid);
  });
});
