import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getApp, resetDatabase, createUser, api, isoDate, addDaysString } from './helpers';
import { readZipEntries } from '../src/lib/zip';

const app = await getApp();
const today = isoDate(new Date());
const tomorrow = addDaysString(today, 1);
let ctx: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDatabase();
  ctx = await createUser({ name: '验收用户' });
});

describe('AC-16 / AC-17 / AC-22 日历范围、项目筛选与改期', () => {
  it('全天排期、定时任务、截止标记与独立日程都出现在同一范围查询里', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '视频带货试跑' });
    const projectUid = project.body.project.uid as string;

    const allDay = await c.post('/api/v1/workbench/tasks', { name: '全天排期任务', start: today, projectUid });
    const timed = await c.post('/api/v1/workbench/tasks', { name: '定时任务', start: { date: today, time: '09:30' }, projectUid });
    const dueOnly = await c.post('/api/v1/workbench/tasks', { name: '只有截止', due: today, projectUid });

    const event = await c.post('/api/v1/workbench/calendar/events', {
      title: '本周内容复盘',
      start: { date: today, time: '20:00' },
      end: { date: today, time: '21:00' },
      projectUid,
      reminderOffset: '1h',
    });
    expect(event.status).toBe(201);
    expect(event.body.editable).toBe(true);
    expect(event.body.reminderAt).toBeTruthy();

    const range = await c.get(`/api/v1/workbench/calendar?from=${today}&to=${tomorrow}`);
    expect(range.status).toBe(200);
    const kinds = range.body.items.map((i: any) => `${i.kind}:${i.task?.uid ?? i.event?.uid}`);
    expect(kinds).toContain(`task:${allDay.body.task.uid}`);
    expect(kinds).toContain(`task:${timed.body.task.uid}`);
    expect(kinds).toContain(`task_due:${dueOnly.body.task.uid}`);
    expect(kinds).toContain(`event:${event.body.uid}`);

    const timedItem = range.body.items.find((i: any) => i.task?.uid === timed.body.task.uid);
    expect(timedItem.hasTime).toBe(true);
    expect(timedItem.time).toBe('09:30');

    // 项目筛选：只返回该项目
    const filtered = await c.get(`/api/v1/workbench/calendar?from=${today}&to=${tomorrow}&projectUid=${projectUid}`);
    expect(filtered.body.items.every((i: any) => i.task?.projectUid === projectUid || i.event?.projectUid === projectUid || !i.task)).toBe(true);

    // 改排期：今天不再出现，明天出现
    const moved = await c.patch(`/api/v1/workbench/tasks/${allDay.body.task.uid}`, { start: tomorrow });
    expect(moved.status).toBe(200);
    const todayAgain = await c.get(`/api/v1/workbench/calendar?from=${today}&to=${tomorrow}`);
    expect(todayAgain.body.items.some((i: any) => i.kind === 'task' && i.date === today && i.task?.uid === allDay.body.task.uid)).toBe(false);
    const tomorrowRange = await c.get(`/api/v1/workbench/calendar?from=${tomorrow}&to=${addDaysString(today, 2)}`);
    expect(tomorrowRange.body.items.some((i: any) => i.kind === 'task' && i.task?.uid === allDay.body.task.uid)).toBe(true);
  });

  it('重复日程「仅这次」写例外，不改变系列本身', async () => {
    const c = api(app, ctx.token);
    const event = await c.post('/api/v1/workbench/calendar/events', {
      title: '每周直播',
      start: { date: today, time: '20:00' },
      recurrence: { type: 'weekly', interval: 1, weekdays: [dowOf(today)] },
    });
    const uid = event.body.uid as string;

    const single = await c.patch(`/api/v1/workbench/calendar/events/${uid}`, {
      scope: 'single',
      occurrenceDate: today,
      start: { date: today, time: '21:30' },
      title: '每周直播（这周改点）',
    });
    expect(single.status).toBe(200);

    const detail = await c.get(`/api/v1/workbench/calendar/events/${uid}`);
    expect(detail.status).toBe(200);
    expect(detail.body.recurrence.type).toBe('weekly');

    const range = await c.get(`/api/v1/workbench/calendar?from=${today}&to=${tomorrow}`);
    const occurrence = range.body.items.find((i: any) => i.kind === 'event' && i.event?.uid === uid);
    expect(occurrence).toBeTruthy();
  });
});

describe('AC-21 ICS 导入导出与订阅', () => {
  it('导出包含 VEVENT，重复导入不产生重复事件', async () => {
    const c = api(app, ctx.token);
    await c.post('/api/v1/workbench/calendar/events', {
      title: '线下看场地',
      start: { date: tomorrow, time: '10:00' },
      end: { date: tomorrow, time: '11:00' },
    });

    const exported = await request(app)
      .get(`/api/v1/workbench/calendar/export?from=${today}&to=${addDaysString(today, 7)}`)
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(exported.status).toBe(200);
    expect(exported.text).toContain('BEGIN:VCALENDAR');
    expect(exported.text).toContain('VEVENT');
    expect(exported.text).toContain('线下看场地');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//workbench//test//CN',
      'BEGIN:VEVENT',
      'UID:ext-001@example.com',
      'DTSTART:20261210T020000Z',
      'DTEND:20261210T030000Z',
      'SUMMARY:外部日程',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const other = await createUser({ name: '导入账号' });
    const o = api(app, other.token);
    const first = await o.post('/api/v1/workbench/calendar/import', { content: ics });
    expect(first.status).toBe(200);
    expect(first.body.created).toBe(1);

    const second = await o.post('/api/v1/workbench/calendar/import', { content: ics });
    expect(second.body.created).toBe(0);
    expect(second.body.skipped).toBe(1);
  });

  it('订阅抓取失败时保留缓存与时间，状态可查', async () => {
    const c = api(app, ctx.token);
    const feed = await c.post('/api/v1/workbench/calendar/feeds', {
      name: '坏掉的订阅',
      url: 'http://127.0.0.1:9/not-found.ics',
    });
    expect(feed.status).toBe(201);

    const refresh = await c.post(`/api/v1/workbench/calendar/feeds/${feed.body.uid}/refresh`);
    expect(refresh.status).toBe(200);

    const feeds = await c.get('/api/v1/workbench/calendar/feeds');
    const row = feeds.body.items.find((f: any) => f.uid === feed.body.uid);
    expect(row.lastStatus).toBe('error');
    expect(row.lastError).toBeTruthy();
    expect(row.lastFetchedAt).toBeTruthy();
  });
});

describe('AC-24 / AC-27 同步幂等与 MCP 写入', () => {
  it('同一 mutationId 重放只落一条记录，稳定 uid 重复创建返回原记录', async () => {
    const c = api(app, ctx.token);
    const uid = 't_stable_uid_demo';
    const mutation = {
      mutationId: 'm-create-stable-1',
      type: 'task.create',
      payload: { uid, name: '离线新建的待办' },
    };

    const first = await c.post('/api/v1/workbench/sync/mutations', { mutations: [mutation] });
    expect(first.body.results[0].status).toBe('ok');

    const replay = await c.post('/api/v1/workbench/sync/mutations', { mutations: [mutation] });
    expect(replay.body.results[0].status).toBe('ok');
    expect(replay.body.results[0].replayed).toBe(true);

    const again = await c.post('/api/v1/workbench/sync/mutations', {
      mutations: [{ mutationId: 'm-create-stable-2', type: 'task.create', payload: { uid, name: '离线新建的待办' } }],
    });
    expect(again.body.results[0].status).toBe('ok');
    expect(again.body.results[0].response.created).toBe(false);

    const tasks = await c.get('/api/v1/workbench/tasks?scope=all');
    expect(tasks.body.items.filter((t: any) => t.uid === uid)).toHaveLength(1);
  });

  it('同一 mutationId 提交不同内容返回幂等冲突，其他实体继续处理', async () => {
    const c = api(app, ctx.token);
    await c.post('/api/v1/workbench/sync/mutations', {
      mutations: [{ mutationId: 'm-dup', type: 'task.create', payload: { name: '第一条' } }],
    });
    const results = await c.post('/api/v1/workbench/sync/mutations', {
      mutations: [
        { mutationId: 'm-dup', type: 'task.create', payload: { name: '内容变了' } },
        { mutationId: 'm-other', type: 'task.create', payload: { name: '另一条' } },
      ],
    });
    expect(results.body.results[0].status).toBe('conflict');
    expect(results.body.results[0].error.code).toBe('idempotency_conflict');
    expect(results.body.results[1].status).toBe('ok');
  });

  it('MCP 用 AI 令牌建任务，变更进入同一通道', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '像素农场小游戏' });
    const projectUid = project.body.project.uid as string;
    const tokenRes = await c.post('/api/v1/workbench/ai/token');
    expect(tokenRes.status).toBe(201);
    const aiToken = tokenRes.body.token as string;

    const tools = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${aiToken}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(tools.status).toBe(200);
    expect(tools.body.result.tools.map((t: any) => t.name)).toContain('create_task');

    const call = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${aiToken}`)
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'create_task', arguments: { name: 'MCP 建的任务', projectUid } },
      });
    expect(call.status).toBe(200);
    expect(call.body.result.content[0].text).toContain('MCP 建的任务');

    const tasks = await c.get(`/api/v1/workbench/tasks?scope=project&projectUid=${projectUid}`);
    expect(tasks.body.items.map((t: any) => t.name)).toContain('MCP 建的任务');

    const changes = await c.get('/api/v1/workbench/changes?after=0&limit=100');
    expect(changes.body.items.some((row: any) => row.op === 'create')).toBe(true);
  });
});

describe('AC-28 / AC-29 / AC-30 AI 草稿、差异与版本冲突', () => {
  async function seedProjectWithNote() {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '视频带货试跑', type: 'ongoing' });
    const projectUid = project.body.project.uid as string;
    const note = await c.post('/api/v1/workbench/notes', {
      projectUid,
      title: '项目说明',
      bodyMarkdown: '## 这是什么\n厨房小件带货。',
      noteType: 'overview',
    });
    return { c, projectUid, project, noteUid: note.body.uid as string };
  }

  it('同一份草稿重复提交只入库一次，来源与建议可预览', async () => {
    const { c, projectUid, project, noteUid } = await seedProjectWithNote();
    const payload = {
      schemaVersion: 1,
      kind: 'project_update',
      projectUid,
      baseRevision: project.body.project.revision,
      title: '第一次整理',
      sourceRefs: [{ key: 's1', type: 'note', targetUid: noteUid, label: '项目说明' }],
      proposals: [
        { key: 'p1', action: 'add_task', title: '补一条选品待办', sourceKeys: ['s1'], evidenceStatus: 'confirmed' },
        { key: 'p2', action: 'add_note', title: '流程补充', bodyMarkdown: '## 流程\n选品 → 拍摄', sourceKeys: ['s1'], evidenceStatus: 'proposed' },
      ],
    };

    const first = await c.post('/api/v1/workbench/ai/drafts', payload);
    expect(first.status).toBe(201);
    expect(first.body.draft.status).toBe('pending');

    const second = await c.post('/api/v1/workbench/ai/drafts', payload);
    expect(second.status).toBe(200);
    expect(second.body.deduped).toBe(true);
    expect(second.body.draft.uid).toBe(first.body.draft.uid);

    const detail = await c.get(`/api/v1/workbench/ai/drafts/${first.body.draft.uid}`);
    expect(detail.status).toBe(200);
    expect(detail.body.diff.rows).toHaveLength(2);
    expect(detail.body.diff.rows.map((r: any) => r.changeType)).toEqual(['new_task', 'new_note']);
    expect(detail.body.draft.sourceRefs[0].label).toBe('项目说明');
  });

  it('只应用选中的建议，写回后产生项目活动与修订', async () => {
    const { c, projectUid, noteUid } = await seedProjectWithNote();
    const draft = await c.post('/api/v1/workbench/ai/drafts', {
      schemaVersion: 1,
      kind: 'project_update',
      projectUid,
      title: '只采纳一项',
      sourceRefs: [{ key: 's1', type: 'note', targetUid: noteUid }],
      proposals: [
        { key: 'keep', action: 'add_note', title: '新资料', bodyMarkdown: '## 选中\n这条会写入', sourceKeys: ['s1'], evidenceStatus: 'confirmed' },
        { key: 'skip', action: 'add_task', title: '不该创建的待办', sourceKeys: ['s1'], evidenceStatus: 'proposed' },
      ],
    });
    const uid = draft.body.draft.uid as string;

    const applied = await c.post(`/api/v1/workbench/ai/drafts/${uid}/apply`, { keys: ['keep'] });
    expect(applied.status).toBe(200);
    expect(applied.body.result.created.notes).toHaveLength(1);
    expect(applied.body.result.created.tasks).toHaveLength(0);

    const notes = await c.get(`/api/v1/workbench/notes?projectUid=${projectUid}`);
    expect(notes.body.items.map((n: any) => n.title)).toContain('新资料');
    expect(notes.body.items.map((n: any) => n.title)).not.toContain('不该创建的待办');

    const tasks = await c.get(`/api/v1/workbench/tasks?projectUid=${projectUid}`);
    expect(tasks.body.items.map((t: any) => t.name)).not.toContain('不该创建的待办');

    const newNote = notes.body.items.find((n: any) => n.title === '新资料');
    const revisions = await c.get(`/api/v1/workbench/notes/${newNote.uid}/revisions`);
    expect(revisions.body.items[0].source).toBe('ai_draft');

    const detail = await c.get(`/api/v1/workbench/projects/${projectUid}`);
    expect(detail.body.activity.some((a: any) => a.entityType === 'project')).toBe(true);

    // 再应用一次同一选择：幂等
    const replay = await c.post(`/api/v1/workbench/ai/drafts/${uid}/apply`, { keys: ['keep'] });
    expect(replay.status).toBe(200);
    expect(replay.body.deduped).toBe(true);
  });

  it('审阅期间项目被改动，应用返回 409 并保留双方内容', async () => {
    const { c, projectUid, project, noteUid } = await seedProjectWithNote();
    const draft = await c.post('/api/v1/workbench/ai/drafts', {
      schemaVersion: 1,
      kind: 'project_update',
      projectUid,
      baseRevision: project.body.project.revision,
      sourceRefs: [{ key: 's1', type: 'note', targetUid: noteUid }],
      proposals: [
        { key: 'p1', action: 'update_project', title: '改简介', projectFields: { description: 'AI 建议的简介' }, sourceKeys: ['s1'], evidenceStatus: 'confirmed' },
      ],
    });
    expect(draft.status).toBe(201);

    const patched = await c.patch(`/api/v1/workbench/projects/${projectUid}`, {
      title: 'ignored',
      description: '人改过的简介',
      baseRevision: project.body.project.revision,
    });
    expect(patched.status).toBe(200);

    const applied = await c.post(`/api/v1/workbench/ai/drafts/${draft.body.draft.uid}/apply`, { keys: ['p1'] });
    expect(applied.status).toBe(409);
    expect(applied.body.code).toBe('version_conflict');
    expect(applied.body.details.current.project.description).toBe('人改过的简介');

    // 草稿仍可读取，项目内容未被覆盖
    const detail = await c.get(`/api/v1/workbench/ai/drafts/${draft.body.draft.uid}`);
    expect(detail.status).toBe(200);
    expect(detail.body.draft.status).toBe('pending');
    const projectNow = await c.get(`/api/v1/workbench/projects/${projectUid}`);
    expect(projectNow.body.project.description).toBe('人改过的简介');
  });

  it('撤销 AI 令牌后 MCP 请求被拒绝，跨账号草稿不可读', async () => {
    const { c, projectUid } = await seedProjectWithNote();
    const tokenRes = await c.post('/api/v1/workbench/ai/token');
    const aiToken = tokenRes.body.token as string;
    await c.del('/api/v1/workbench/ai/token');

    const rejected = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${aiToken}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(rejected.status).toBe(401);

    const draft = await c.post('/api/v1/workbench/ai/drafts', {
      kind: 'project_update',
      projectUid,
      title: '私有草稿',
      proposals: [],
    });
    const other = await createUser({ name: '别的账号' });
    const o = api(app, other.token);
    expect((await o.get(`/api/v1/workbench/ai/drafts/${draft.body.draft.uid}`)).status).toBe(404);
  });
});

describe('AC-32 / AC-33 导入、导出与备份恢复', () => {
  it('CSV 预检报告行级问题，导入后可重复执行且有报告', async () => {
    const c = api(app, ctx.token);
    const csv = ['name,status,due,tags', '拍首条样片,待做,2026-12-08,拍摄;选品', ',待做,,', '异常状态任务,不存在的状态,,'].join('\n');

    const preview = await c.post('/api/v1/workbench/imports', { kind: 'tasks_csv', content: csv, filename: 'demo.csv' });
    expect(preview.status).toBe(201);
    expect(preview.body.preview.errors.length).toBeGreaterThanOrEqual(1);

    const applied = await c.post(`/api/v1/workbench/imports/${preview.body.jobUid}/apply`);
    expect(applied.status).toBe(200);
    expect(applied.body.report.created).toBeGreaterThanOrEqual(1);

    const again = await c.post(`/api/v1/workbench/imports/${preview.body.jobUid}/apply`);
    expect(again.body.alreadyApplied).toBe(true);
    expect(again.body.report.created).toBe(applied.body.report.created);
  });

  it('完整备份导出后可在另一个账号恢复任务、项目、资料、灵感与日历事件', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '待恢复项目' });
    const projectUid = project.body.project.uid as string;
    await c.post('/api/v1/workbench/tasks', { name: '待恢复任务', projectUid, due: today });
    await c.post('/api/v1/workbench/notes', { projectUid, title: '待恢复资料', bodyMarkdown: '## 内容\n原文' });
    await c.post('/api/v1/workbench/inbox', { content: '待恢复灵感' });
    // 日历事件（带提醒偏移）——2026-12-06 之前备份恢复会把它弄丢
    const ev = await c.post('/api/v1/workbench/calendar/events', {
      title: '待恢复日程',
      start: { date: today, time: '20:00' },
      allDay: false,
      projectUid,
      reminderOffset: '1h',
    });
    expect(ev.status).toBe(201);
    const evStart = ev.body.startAt as string;

    const exportJob = await c.post('/api/v1/workbench/exports', { kind: 'workspace_json' });
    expect(exportJob.status).toBe(201);
    const download = await request(app)
      .get(`/api/v1/workbench/exports/${exportJob.body.uid}/download`)
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(download.status).toBe(200);
    const backup = JSON.parse(download.text);
    expect(backup.tasks?.length).toBeGreaterThanOrEqual(1);

    const restoreUser = await createUser({ name: '恢复账号' });
    const r = api(app, restoreUser.token);
    const job = await r.post('/api/v1/workbench/imports', {
      kind: 'workspace_json',
      content: download.text,
      filename: 'backup.json',
    });
    expect(job.status).toBe(201);
    const restored = await r.post(`/api/v1/workbench/imports/${job.body.jobUid}/apply`);
    expect(restored.status).toBe(200);
    expect(restored.body.report.created).toBeGreaterThanOrEqual(3);

    const tasks = await r.get('/api/v1/workbench/tasks?scope=all');
    expect(tasks.body.items.map((t: any) => t.name)).toContain('待恢复任务');
    const projects = await r.get('/api/v1/workbench/projects');
    expect(projects.body.items.map((p: any) => p.name)).toContain('待恢复项目');
    const notes = await r.get('/api/v1/workbench/notes');
    expect(notes.body.items.map((n: any) => n.title)).toContain('待恢复资料');

    // 日历事件也恢复：同一时区下 startAt 应逐毫秒一致，项目归属重映射，提醒偏移保留
    const restoredProject = projects.body.items.find((p: any) => p.name === '待恢复项目');
    const range = await r.get(`/api/v1/workbench/calendar?from=${today}&to=${tomorrow}`);
    expect(range.status).toBe(200);
    const restoredEvent = (range.body.items as any[]).find(
      (i) => i.kind === 'event' && i.event?.title === '待恢复日程'
    );
    expect(restoredEvent).toBeTruthy();
    expect(restoredEvent.event.startAt).toBe(evStart);
    expect(restoredEvent.event.reminderOffset).toBe('1h');
    expect(restoredEvent.event.projectUid).toBe(restoredProject.uid);
  });

  it('备份 JSON 导入预检：给出新建/跳过数量，应用后重复导入全部跳过', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '预检项目' });
    await c.post('/api/v1/workbench/tasks', { name: '预检任务', projectUid: project.body.project.uid, due: today });

    const exportJob = await c.post('/api/v1/workbench/exports', { kind: 'workspace_json' });
    const download = await request(app)
      .get(`/api/v1/workbench/exports/${exportJob.body.uid}/download`)
      .set('Authorization', `Bearer ${ctx.token}`);
    expect(download.status).toBe(200);
    const backup = download.text;

    // 第一次预检：这份数据从未导入过（现有记录没有 legacyId）→ 全部按新建计
    const first = await c.post('/api/v1/workbench/imports', {
      kind: 'workspace_json',
      content: backup,
      filename: 'backup.json',
    });
    expect(first.status).toBe(201);
    expect(first.body.preview.willCreate).toBe(2);
    expect(first.body.preview.willSkip).toBe(0);

    // 应用写入后，现有记录的 legacyId 就是备份里的 uid → 再预检同一份备份应全部跳过
    const applied = await c.post(`/api/v1/workbench/imports/${first.body.jobUid}/apply`);
    expect(applied.status).toBe(200);
    const second = await c.post('/api/v1/workbench/imports', {
      kind: 'workspace_json',
      content: backup,
      filename: 'backup.json',
    });
    expect(second.status).toBe(201);
    expect(second.body.preview.willCreate).toBe(0);
    expect(second.body.preview.willSkip).toBe(2);
    expect(second.body.preview.overlap.projects.skip).toBe(1);
    expect(second.body.preview.overlap.tasks.skip).toBe(1);

    // 对照：全新 uid 的内容 → 预检按新建计
    const fresh = await c.post('/api/v1/workbench/imports', {
      kind: 'workspace_json',
      content: JSON.stringify({
        app: 'workbench',
        projects: [{ uid: 'fresh-p-1', name: '全新项目' }],
        tasks: [{ uid: 'fresh-t-1', name: '全新任务' }],
      }),
    });
    expect(fresh.status).toBe(201);
    expect(fresh.body.preview.willCreate).toBe(2);
    expect(fresh.body.preview.willSkip).toBe(0);
  });

  it('CSV 预检报告未知列，apply 报告一致', async () => {
    const c = api(app, ctx.token);
    const csv = ['name,status,未知列', '带未知列任务,待做,随便'].join('\n');
    const preview = await c.post('/api/v1/workbench/imports', { kind: 'tasks_csv', content: csv, filename: 'u.csv' });
    expect(preview.status).toBe(201);
    expect(preview.body.preview.unknownFields).toEqual(['未知列']);

    const applied = await c.post(`/api/v1/workbench/imports/${preview.body.jobUid}/apply`);
    expect(applied.status).toBe(200);
    expect(applied.body.report.unknownFields).toEqual(['未知列']);
    expect(applied.body.report.created).toBe(1);
  });

  it('完整备份 ZIP：打包备份 JSON 与全部附件，包内条目可解析校验', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '附件打包项目' });
    const projectUid = project.body.project.uid as string;

    // 上传一个带中文文件名的附件（纯文本在白名单内）
    const upload = await request(app)
      .post('/api/v1/workbench/resources/upload')
      .set('Authorization', `Bearer ${ctx.token}`)
      .field('ownerType', 'project')
      .field('ownerUid', projectUid)
      .attach('file', Buffer.from('附件内容-打包验证'), { filename: '验收说明.txt', contentType: 'text/plain' });
    expect(upload.status).toBe(201);

    const exportJob = await c.post('/api/v1/workbench/exports', { kind: 'workspace_zip' });
    expect(exportJob.status).toBe(201);
    expect(exportJob.body.filename).toMatch(/\.zip$/);

    const download = await request(app)
      .get(`/api/v1/workbench/exports/${exportJob.body.uid}/download`)
      .set('Authorization', `Bearer ${ctx.token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(download.status).toBe(200);

    // 用测试侧的 ZIP 读取器按 central directory 遍历 + CRC 校验
    const zip = download.body as Buffer;
    const entries = readZipEntries(zip);
    const names = entries.map((e) => e.name);
    expect(names).toContain('workbench-backup.json');
    const attachment = entries.find((e) => e.name.startsWith('attachments/project/') && e.name.endsWith('.txt'));
    expect(attachment).toBeTruthy();
    expect(attachment!.data.toString('utf8')).toBe('附件内容-打包验证');

    const backup = JSON.parse(entries.find((e) => e.name === 'workbench-backup.json')!.data.toString('utf8'));
    expect(backup.counts.projects).toBeGreaterThanOrEqual(1);
    expect(backup.app).toBe('workbench');
  });
});

function dowOf(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
