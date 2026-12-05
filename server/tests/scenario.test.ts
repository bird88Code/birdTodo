import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDatabase, createUser, api, isoDate, addDaysString } from './helpers';

/**
 * AC-35：两条完整场景连续跑通，并与一条独立「周日对账」共存。
 * 场景 A（小游戏）：仓库/资料 → 功能任务 → 待验收 → 完成 → 复盘。
 * 场景 B（视频带货）：手机灵感 → 转待办 → 排期进日历 → 素材链接 → 完成 → 复盘。
 */
const app = await getApp();
let ctx: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  await resetDatabase();
  ctx = await createUser({ name: '场景用户' });
});

describe('AC-35 两条完整场景', () => {
  it('小游戏从资料到复盘，视频带货从灵感到复盘，独立周日对账共存', async () => {
    const c = api(app, ctx.token);
    const today = isoDate(new Date());

    /* ---------- 场景 A：像素农场小游戏 ---------- */
    const farm = await c.post('/api/v1/workbench/projects', {
      name: '像素农场小游戏',
      description: '种菜 + 合成，先做单机版验证留存',
      type: 'delivery',
      templateKey: 'dev_project',
    });
    expect(farm.status).toBe(201);
    const farmUid = farm.body.project.uid as string;

    // 从已有仓库资料整理出一页功能说明
    const spec = await c.post('/api/v1/workbench/notes', {
      projectUid: farmUid,
      title: '核心玩法与验收',
      bodyMarkdown: '## 核心循环\n- 种菜 → 收获 → 合成\n- 通关第 5 关后的复玩率 ≥ 40%',
      noteType: 'workflow',
    });
    expect(spec.status).toBe(201);

    // 功能任务：实现 → 待验收 → 完成
    const feature = await c.post('/api/v1/workbench/tasks', {
      name: '实现关卡合成逻辑',
      projectUid: farmUid,
      start: today,
      due: today,
      priority: 'high',
    });
    expect(feature.status).toBe(201);
    const featureUid = feature.body.task.uid as string;

    for (const action of ['start', 'in_review']) {
      const step = await c.post(`/api/v1/workbench/tasks/${featureUid}/${action}`, {});
      expect(step.status).toBe(200);
    }
    const inReview = await c.get(`/api/v1/workbench/tasks/${featureUid}`);
    expect(inReview.body.status).toBe('in_review');
    expect(inReview.body.deliveryAt).toBeTruthy();

    const done = await c.post(`/api/v1/workbench/tasks/${featureUid}/complete`, {});
    expect(done.status).toBe(200);
    const completed = await c.get(`/api/v1/workbench/tasks/${featureUid}`);
    expect(completed.body.status).toBe('done');

    // 按一周收口写复盘，并链接完成的任务
    const review = await c.post('/api/v1/workbench/notes', {
      projectUid: farmUid,
      title: '第 1 周复盘',
      bodyMarkdown: `本周完成：关卡合成逻辑（任务 ${featureUid}）。\n下周：机型兼容。`,
      noteType: 'review',
    });
    expect(review.status).toBe(201);

    const searched = await c.get('/api/v1/workbench/search?q=' + encodeURIComponent('关卡合成逻辑'));
    expect(searched.status).toBe(200);
    const hits = searched.body.items || [];
    expect(hits.some((h: any) => h.type === 'note')).toBe(true);

    /* ---------- 场景 B：视频带货试跑 ---------- */
    const biz = await c.post('/api/v1/workbench/projects', {
      name: '视频带货试跑',
      description: '厨房与家居小件，先跑 10 条样本',
      type: 'ongoing',
    });
    const bizUid = biz.body.project.uid as string;

    // 手机里只写一句话的灵感（无标题）
    const idea = await c.post('/api/v1/workbench/inbox', {
      content: '刷到卖厨房收纳的号，客单价 79，评论区都在问尺寸，可以做尺寸对比视频。',
      link: 'https://example.com/inspiration/kitchen-storage',
    });
    expect(idea.status).toBe(201);
    const ideaUid = idea.body.item.uid as string;

    // 转成待办并归入业务项目
    const converted = await c.post(`/api/v1/workbench/inbox/${ideaUid}/convert`, {
      type: 'task',
      title: '拍首条样片（收纳盒）',
      projectUid: bizUid,
    });
    expect(converted.status).toBe(200);
    const sampleUid = converted.body.targetUid as string;

    const sample = await c.get(`/api/v1/workbench/tasks/${sampleUid}`);
    expect(sample.body.status).not.toBe('done');
    expect(sample.body.note).toContain('厨房收纳');

    // 排期进今天，日历范围里能看到同一条
    await c.patch(`/api/v1/workbench/tasks/${sampleUid}`, { start: today, tags: ['拍摄'] });
    const range = await c.get(`/api/v1/workbench/calendar?from=${today}&to=${addDaysString(today, 1)}`);
    expect(range.status).toBe(200);
    const items = (range.body.items || []).filter((i: any) => i.task?.uid === sampleUid);
    expect(items.length).toBeGreaterThan(0);

    // 素材链接挂到任务上
    const link = await c.post('/api/v1/workbench/resources/link', {
      ownerType: 'task',
      ownerUid: sampleUid,
      url: 'https://example.com/materials/kitchen-storage',
      filename: '选品素材',
    });
    expect(link.status).toBe(201);

    // 勾选完成，今天页的完成组能看到同一条
    const finished = await c.post(`/api/v1/workbench/tasks/${sampleUid}/complete`, {});
    expect(finished.status).toBe(200);
    const todayView = await c.get(`/api/v1/workbench/today?date=${today}`);
    expect(todayView.body.completedToday.some((t: any) => t.uid === sampleUid)).toBe(true);

    // 写复盘：链接转化来源与完成的任务
    await c.post('/api/v1/workbench/notes', {
      projectUid: bizUid,
      title: '首条样片复盘',
      bodyMarkdown: `来源灵感 ${ideaUid}；样片任务 ${sampleUid} 已完成。3 秒完播待看数据。`,
      noteType: 'review',
    });

    /* ---------- 独立「周日对账」与两条场景共存 ---------- */
    const weekly = await c.post('/api/v1/workbench/tasks', {
      name: '周日对账',
      recurrence: { type: 'weekly', interval: 1, weekdays: [0] },
      start: today,
    });
    expect(weekly.status).toBe(201);
    const weeklyUid = weekly.body.task.uid as string;

    const weeklyView = await c.get(`/api/v1/workbench/tasks/${weeklyUid}`);
    expect(weeklyView.body.recurrencePreview.length).toBeGreaterThan(0);

    // 全部待办里三条线索都还在，且项目筛选正确
    const farmTasks = await c.get(`/api/v1/workbench/tasks?scope=project&status=all&projectUid=${farmUid}`);
    expect(farmTasks.body.items.some((t: any) => t.uid === featureUid)).toBe(true);
    const bizTasks = await c.get(`/api/v1/workbench/tasks?scope=project&status=all&projectUid=${bizUid}`);
    expect(bizTasks.body.items.some((t: any) => t.uid === sampleUid)).toBe(true);
    const personal = await c.get('/api/v1/workbench/tasks?scope=personal');
    expect(personal.body.items.some((t: any) => t.uid === weeklyUid)).toBe(true);

    // 两个项目的概览都能给出最近资料与进度
    const farmOverview = await c.get(`/api/v1/workbench/projects/${farmUid}`);
    expect(farmOverview.body.recentNotes.length).toBeGreaterThan(0);
    const bizOverview = await c.get(`/api/v1/workbench/projects/${bizUid}`);
    expect(bizOverview.body.recentNotes.length).toBeGreaterThan(0);
  });
});
