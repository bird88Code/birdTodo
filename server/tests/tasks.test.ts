import { beforeEach, describe, expect, it } from 'vitest';
import { getApp, resetDatabase, createUser, api, addDaysString, isoDate } from './helpers';

const app = await getApp();
const today = isoDate(new Date());

async function setup() {
  await resetDatabase();
  return createUser({ name: '验收用户' });
}

let ctx: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
  ctx = await setup();
});

describe('AC-05 / AC-36 / AC-37 / AC-38 同一任务在多个视图之间流转', () => {
  it('无日期的日常待办能从「全部待办 · 日常 · 无日期」找到，安排到今天后出现在今天页', async () => {
    const c = api(app, ctx.token);

    const created = await c.post('/api/v1/workbench/tasks', { name: '买电池' });
    expect(created.status).toBe(201);
    const uid = created.body.task.uid as string;
    expect(created.body.task.projectUid).toBeNull();
    expect(created.body.task.startDate).toBeNull();

    const nodate = await c.get('/api/v1/workbench/tasks?scope=personal&dateFilter=nodate');
    expect(nodate.status).toBe(200);
    expect(nodate.body.items.map((t: any) => t.uid)).toContain(uid);

    const todayBefore = await c.get(`/api/v1/workbench/today?date=${today}`);
    expect(todayBefore.body.plannedToday.map((t: any) => t.uid)).not.toContain(uid);

    const scheduled = await c.patch(`/api/v1/workbench/tasks/${uid}`, { start: today });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.startDate).toBe(today);

    const todayAfter = await c.get(`/api/v1/workbench/today?date=${today}`);
    expect(todayAfter.body.plannedToday.map((t: any) => t.uid)).toContain(uid);

    // 同一 UID：今天页与全部待办引用的是同一条任务
    const all = await c.get('/api/v1/workbench/tasks?scope=personal&dateFilter=hasdate');
    const sameTask = all.body.items.find((t: any) => t.uid === uid);
    expect(sameTask?.name).toBe('买电池');
    expect(sameTask?.startDate).toBe(today);
  });

  it('把无日期任务归到项目再取消归属，保留 UID、正文与提醒设置', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '视频带货试跑', type: 'ongoing' });
    const projectUid = project.body.project.uid as string;
    const task = await c.post('/api/v1/workbench/tasks', {
      name: '选 10 个厨房收纳候选品',
      note: '客单价 50-150，佣金 ≥ 15%',
      reminderOffset: '1d',
    });
    const uid = task.body.task.uid as string;

    const moved = await c.post('/api/v1/workbench/tasks/batch', {
      uids: [uid],
      op: { type: 'assignProject', projectUid },
    });
    expect(moved.status).toBe(200);
    expect(moved.body.results[0].ok).toBe(true);
    expect(moved.body.results[0].task.projectUid).toBe(projectUid);

    const projectTasks = await c.get(`/api/v1/workbench/tasks?scope=project&projectUid=${projectUid}`);
    expect(projectTasks.body.items.map((t: any) => t.uid)).toContain(uid);

    const projectDetail = await c.get(`/api/v1/workbench/projects/${projectUid}`);
    expect(projectDetail.body.openTasks.map((t: any) => t.uid)).toContain(uid);

    const cleared = await c.post('/api/v1/workbench/tasks/batch', {
      uids: [uid],
      op: { type: 'assignProject', projectUid: null },
    });
    expect(cleared.body.results[0].task.projectUid).toBeNull();
    expect(cleared.body.results[0].task.uid).toBe(uid);
    expect(cleared.body.results[0].task.note).toBe('客单价 50-150，佣金 ≥ 15%');
    expect(cleared.body.results[0].task.reminderOffset).toBe('1d');

    const personal = await c.get('/api/v1/workbench/tasks?scope=personal&dateFilter=nodate');
    expect(personal.body.items.map((t: any) => t.uid)).toContain(uid);
  });

  it('批量改期后，全部待办与今天页显示同一个最新排期', async () => {
    const c = api(app, ctx.token);
    const first = await c.post('/api/v1/workbench/tasks', { name: '任务 A', start: today });
    const second = await c.post('/api/v1/workbench/tasks', { name: '任务 B' });
    const tomorrow = addDaysString(today, 1);

    const res = await c.post('/api/v1/workbench/tasks/batch', {
      uids: [first.body.task.uid, second.body.task.uid],
      op: { type: 'reschedule', date: tomorrow },
    });
    expect(res.body.results.every((r: any) => r.ok)).toBe(true);

    const todayPage = await c.get(`/api/v1/workbench/today?date=${today}`);
    expect(todayPage.body.plannedToday).toHaveLength(0);

    const tomorrowPage = await c.get(`/api/v1/workbench/today?date=${tomorrow}`);
    expect(tomorrowPage.body.plannedToday.map((t: any) => t.uid).sort()).toEqual(
      [first.body.task.uid, second.body.task.uid].sort()
    );

    const changes = await c.get('/api/v1/workbench/changes?after=0&limit=200');
    expect(changes.body.items.some((row: any) => row.entityUid === first.body.task.uid)).toBe(true);
  });

  it('筛选项目、日常、重复与待验收任务', async () => {
    const c = api(app, ctx.token);
    const project = await c.post('/api/v1/workbench/projects', { name: '像素农场小游戏' });
    const projectUid = project.body.project.uid as string;

    const projectTask = await c.post('/api/v1/workbench/tasks', { name: '提审前跑一遍机型兼容', projectUid, status: 'in_review' });
    const personalTask = await c.post('/api/v1/workbench/tasks', { name: '买电池' });
    const recurring = await c.post('/api/v1/workbench/tasks', {
      name: '周日对账',
      recurrence: { type: 'weekly', interval: 1, weekdays: [0] },
    });

    const projectScope = await c.get('/api/v1/workbench/tasks?scope=project');
    expect(projectScope.body.items.map((t: any) => t.uid)).toContain(projectTask.body.task.uid);
    expect(projectScope.body.items.map((t: any) => t.uid)).not.toContain(personalTask.body.task.uid);

    const personalScope = await c.get('/api/v1/workbench/tasks?scope=personal');
    expect(personalScope.body.items.map((t: any) => t.uid)).toContain(personalTask.body.task.uid);
    expect(personalScope.body.items.map((t: any) => t.uid)).toContain(recurring.body.task.uid);

    const review = await c.get('/api/v1/workbench/tasks?status=in_review');
    expect(review.body.items.map((t: any) => t.uid)).toEqual([projectTask.body.task.uid]);

    const repeated = await c.get('/api/v1/workbench/tasks?dateFilter=recurring');
    expect(repeated.body.items.map((t: any) => t.uid)).toEqual([recurring.body.task.uid]);
  });
});

describe('AC-06 状态流转与完成记录', () => {
  it('待验收写入交付时间，重新打开不会产生重复完成', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/tasks', { name: '拍首条样片（收纳盒）' });
    const uid = created.body.task.uid as string;

    const review = await c.post(`/api/v1/workbench/tasks/${uid}/in_review`);
    expect(review.status).toBe(200);
    expect(review.body.status).toBe('in_review');
    expect(review.body.deliveryAt).toBeTruthy();

    const done = await c.post(`/api/v1/workbench/tasks/${uid}/complete`);
    expect(done.body.status).toBe('done');
    const firstCompletedAt = done.body.completedAt;
    expect(firstCompletedAt).toBeTruthy();

    const reopened = await c.post(`/api/v1/workbench/tasks/${uid}/reopen`);
    expect(reopened.body.status).toBe('not_started');
    expect(reopened.body.completedAt).toBeNull();

    const doneAgain = await c.post(`/api/v1/workbench/tasks/${uid}/complete`);
    expect(doneAgain.body.status).toBe('done');

    // 同日完成只记一次完成记录
    const todayPage = await c.get(`/api/v1/workbench/today?date=${today}`);
    expect(todayPage.body.completedToday.filter((t: any) => t.uid === uid)).toHaveLength(1);

    const cancelled = await c.post(`/api/v1/workbench/tasks/${uid}/cancel`);
    expect(cancelled.body.status).toBe('cancelled');
    const history = await c.get('/api/v1/workbench/tasks?status=history');
    expect(history.body.items.map((t: any) => t.uid)).toContain(uid);
  });
});

describe('AC-12 子任务与检查项', () => {
  it('存在未完成子任务时父任务完成返回 409，带 cascadeSubtasks 可以级联', async () => {
    const c = api(app, ctx.token);
    const parent = await c.post('/api/v1/workbench/tasks', { name: '发布第一条视频' });
    const parentUid = parent.body.task.uid as string;
    const child = await c.post('/api/v1/workbench/tasks', { name: '剪 3 条开头', parentUid });
    const check = await c.post('/api/v1/workbench/tasks', { name: '封面尺寸 3:4', parentUid, isChecklistItem: true });

    const blocked = await c.post(`/api/v1/workbench/tasks/${parentUid}/complete`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.details.reason).toBe('subtasks_pending');

    const cascaded = await c.post(`/api/v1/workbench/tasks/${parentUid}/complete`, { cascadeSubtasks: true });
    expect(cascaded.status).toBe(200);

    const detail = await c.get(`/api/v1/workbench/tasks/${parentUid}`);
    expect(detail.body.subtasks.map((t: any) => t.uid)).toEqual([child.body.task.uid]);
    expect(detail.body.checklist.map((t: any) => t.uid)).toEqual([check.body.task.uid]);
    expect(detail.body.subtasks[0].status).toBe('done');
    expect(detail.body.checklist[0].status).toBe('done');
  });
});

describe('AC-18 / AC-19 重复规则与时间边界', () => {
  it('每周两天：预览包含两天，完成后只记一次实例，重试不重复', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/tasks', {
      name: '直播复盘',
      start: today,
      recurrence: { type: 'weekly', interval: 1, weekdays: [1, 4] },
    });
    const uid = created.body.task.uid as string;
    expect(created.body.task.recurrence.weekdays).toEqual([1, 4]);

    const detail = await c.get(`/api/v1/workbench/tasks/${uid}`);
    expect(detail.body.recurrencePreview).toHaveLength(3);

    // 通过同步通道完成；同一 mutationId 重放属于「重试」，不能产生第二个实例
    const mutationId = 'm-complete-recurring-1';
    const firstSync = await c.post('/api/v1/workbench/sync/mutations', {
      mutations: [
        {
          mutationId,
          type: 'task.transition',
          payload: { uid, action: 'complete', baseRevision: created.body.task.revision },
        },
      ],
    });
    expect(firstSync.body.results[0].status).toBe('ok');

    const occurrences = await c.get(`/api/v1/workbench/tasks/${uid}`);
    expect(occurrences.body.occurrences).toHaveLength(1);
    const firstKey = occurrences.body.occurrences[0].occurrenceKey;
    expect(firstKey).toBe(today);

    const replay = await c.post('/api/v1/workbench/sync/mutations', {
      mutations: [
        {
          mutationId,
          type: 'task.transition',
          payload: { uid, action: 'complete', baseRevision: created.body.task.revision },
        },
      ],
    });
    expect(replay.body.results[0].status).toBe('ok');
    expect(replay.body.results[0].replayed).toBe(true);

    const occurrencesAgain = await c.get(`/api/v1/workbench/tasks/${uid}`);
    expect(occurrencesAgain.body.occurrences).toHaveLength(1);
  });

  it('每月末：2 月只落在 28 日，31 日规则在短月跳过', async () => {
    const c = api(app, ctx.token);
    const endOfMonth = await c.post('/api/v1/workbench/tasks', {
      name: '月末对账',
      start: '2027-01-31',
      recurrence: { type: 'monthly', interval: 1, monthDay: -1 },
    });
    const uid = endOfMonth.body.task.uid as string;
    const detail = await c.get(`/api/v1/workbench/tasks/${uid}`);
    const preview = detail.body.recurrencePreview as string[];
    expect(preview.some((d) => d.startsWith('2027-02-28'))).toBe(true);

    const day31 = await c.post('/api/v1/workbench/tasks', {
      name: '每月 31 号',
      start: '2027-01-31',
      recurrence: { type: 'monthly', interval: 1, monthDay: 31 },
    });
    const day31Detail = await c.get(`/api/v1/workbench/tasks/${day31.body.task.uid}`);
    expect((day31Detail.body.recurrencePreview as string[]).some((d) => d.startsWith('2027-02-'))).toBe(false);
  });

  it('全天截止按账号时区落在当天 23:59，带时间的任务保留具体时刻', async () => {
    const c = api(app, ctx.token);
    const allDay = await c.post('/api/v1/workbench/tasks', { name: '全天截止', due: '2026-12-20' });
    expect(allDay.body.task.dueHasTime).toBe(false);
    expect(allDay.body.task.dueDate).toBe('2026-12-20');

    const timed = await c.post('/api/v1/workbench/tasks', { name: '定时截止', due: { date: '2026-12-20', time: '18:30' } });
    expect(timed.body.task.dueHasTime).toBe(true);
    expect(timed.body.task.dueTime).toBe('18:30');

    const stored = new Date(timed.body.task.dueAt);
    const local = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(stored);
    expect(local).toContain('2026-12-20');
    expect(local).toContain('18:30');
  });
});

describe('AC-25 版本冲突（同一任务两端修改）', () => {
  it('第二次写入带旧版本时返回 409 与当前服务器版本', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/tasks', { name: '选品清单' });
    const uid = created.body.task.uid as string;
    const baseRevision = created.body.task.revision as number;

    const first = await c.patch(`/api/v1/workbench/tasks/${uid}`, { name: '选品清单（桌面改）', baseRevision });
    expect(first.status).toBe(200);
    expect(first.body.revision).toBe(baseRevision + 1);

    const second = await c.patch(`/api/v1/workbench/tasks/${uid}`, { name: '选品清单（手机改）', baseRevision });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('version_conflict');
    expect(second.body.details.current.name).toBe('选品清单（桌面改）');
  });
});

describe('AC-26 账号隔离', () => {
  it('其他账号无法读取、检索或修改当前账号的数据', async () => {
    const c = api(app, ctx.token);
    const created = await c.post('/api/v1/workbench/tasks', { name: '只属于老代的待办' });
    const other = await createUser({ name: '另一个账号' });
    const o = api(app, other.token);

    expect((await o.get(`/api/v1/workbench/tasks/${created.body.task.uid}`)).status).toBe(404);
    const search = await o.get('/api/v1/workbench/search?q=' + encodeURIComponent('只属于老代'));
    expect(search.body.items).toHaveLength(0);
    expect((await o.patch(`/api/v1/workbench/tasks/${created.body.task.uid}`, { name: '偷改' })).status).toBe(404);
  });
});

describe('AC-20 提醒排期与改期撤销', () => {
  it('改期后旧时刻的待投递计划被撤销，只剩下新时刻一条待投递', async () => {
    const c = api(app, ctx.token);
    const firstDay = addDaysString(today, 1);

    const created = await c.post('/api/v1/workbench/tasks', {
      name: '改期检查',
      start: firstDay,
      reminderOffset: '1h',
    });
    expect(created.status).toBe(201);
    const uid = created.body.task.uid as string;
    const firstFire = created.body.task.reminderAt as string | null;
    expect(firstFire).toBeTruthy();

    const before = (await c.get('/api/v1/workbench/reminders?filter=all')).body.items as any[];
    const beforeRows = before.filter((r) => r.subjectUid === uid);
    expect(beforeRows).toHaveLength(1);
    expect(beforeRows[0].state).toBe('pending');
    expect(beforeRows[0].fireAt).toBe(firstFire);

    const secondDay = addDaysString(today, 2);
    const moved = await c.patch(`/api/v1/workbench/tasks/${uid}`, { start: secondDay });
    expect(moved.status).toBe(200);
    const secondFire = moved.body.reminderAt as string | null;
    expect(secondFire).toBeTruthy();
    expect(secondFire).not.toBe(firstFire);

    const after = (await c.get('/api/v1/workbench/reminders?filter=all')).body.items as any[];
    const rows = after.filter((r) => r.subjectUid === uid);
    const oldRow = rows.find((r) => r.fireAt === firstFire);
    const newRow = rows.find((r) => r.fireAt === secondFire);
    // 旧时刻未投递：撤销；新时刻只有一条待投递
    expect(oldRow?.state).toBe('cancelled');
    expect(newRow?.state).toBe('pending');
    expect(rows.filter((r) => r.state === 'pending')).toHaveLength(1);

    const upcoming = (await c.get('/api/v1/workbench/reminders?filter=upcoming')).body.items as any[];
    const up = upcoming.filter((r) => r.subjectUid === uid);
    expect(up).toHaveLength(1);
    expect(up[0].fireAt).toBe(secondFire);
  });
});
