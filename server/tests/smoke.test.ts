import { describe, expect, it, beforeAll } from 'vitest';
import { addDaysString, api, createUser, getApp, resetDatabase, isoDate } from './helpers';

describe('底座冒烟', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  beforeAll(async () => {
    app = await getApp();
    await resetDatabase();
  });

  it('注册、登录与账号隔离', async () => {
    const a = await createUser({ email: 'a@example.com' });
    const b = await createUser({ email: 'b@example.com' });
    const me = await api(app, a.token).get('/api/v1/birdtodo/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('a@example.com');

    const created = await api(app, a.token).post('/api/v1/workbench/tasks', { name: 'A 的任务' });
    expect(created.status).toBe(201);
    const aList = await api(app, a.token).get('/api/v1/birdtodo/tasks');
    expect(aList.body.items.map((task: { uid: string }) => task.uid)).toContain(created.body.task.uid);

    const bList = await api(app, b.token).get('/api/v1/birdtodo/tasks');
    expect(bList.body.items).toHaveLength(0);

    const noAuth = await api(app, 'bad-token').get('/api/v1/birdtodo/tasks');
    expect(noAuth.status).toBe(401);
  });

  it('日常待办可在无日期条件下创建与找回', async () => {
    const u = await createUser();
    const created = await api(app, u.token).post('/api/v1/birdtodo/tasks', { name: '买电池' });
    expect(created.status).toBe(201);
    expect(created.body.task.uid).toBeTruthy();

    const nodate = await api(app, u.token).get('/api/v1/birdtodo/tasks?scope=personal&dateFilter=nodate');
    expect(nodate.body.items.map((t: any) => t.name)).toContain('买电池');
  });

  it('项目 + 任务 + 今天视图', async () => {
    const u = await createUser();
    const project = await api(app, u.token).post('/api/v1/birdtodo/projects', { name: '小游戏', type: 'delivery' });
    expect(project.status).toBe(201);
    const uid = project.body.project.uid;

    const today = isoDate(new Date());
    const task = await api(app, u.token).post('/api/v1/birdtodo/tasks', {
      name: '写关卡逻辑',
      projectUid: uid,
      start: today,
    });
    expect(task.status).toBe(201);
    expect(task.body.task.projectUid).toBe(uid);

    const todayRes = await api(app, u.token).get(`/api/v1/birdtodo/today?date=${today}`);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.plannedToday.length).toBeGreaterThan(0);
  });

  it('灵感转待办与幂等', async () => {
    const u = await createUser();
    const item = await api(app, u.token).post('/api/v1/birdtodo/inbox', { content: '想做一个视频带货号' });
    expect(item.status).toBe(201);
    const inboxUid = item.body.item.uid;

    const first = await api(app, u.token).post(`/api/v1/birdtodo/inbox/${inboxUid}/convert`, { type: 'task', title: '起号' });
    expect(first.status).toBe(200);
    const second = await api(app, u.token).post(`/api/v1/birdtodo/inbox/${inboxUid}/convert`, { type: 'task', title: '起号' });
    expect(second.body.converted).toBe(false);
    expect(second.body.targetUid).toBe(first.body.targetUid);
  });

  it('项目详情带下一步与统计', async () => {
    const u = await createUser();
    const project = await api(app, u.token).post('/api/v1/birdtodo/projects', { name: '视频带货', type: 'ongoing' });
    const uid = project.body.project.uid;
    await api(app, u.token).post('/api/v1/birdtodo/tasks', { name: '拍样片', projectUid: uid });
    const detail = await api(app, u.token).get(`/api/v1/birdtodo/projects/${uid}`);
    expect(detail.status).toBe(200);
    expect(detail.body.openTasks[0].name).toBe('拍样片');
    expect(detail.body.project.nextStep.name).toBe('拍样片');
    void addDaysString;
  });
});
