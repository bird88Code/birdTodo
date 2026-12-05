import request from 'supertest';
import type { Express } from 'express';
import { sequelize } from '../src/db/models';

let cachedApp: Express | null = null;

export async function getApp(): Promise<Express> {
  if (!cachedApp) {
    const { createApp } = await import('../src/app');
    cachedApp = createApp();
  }
  return cachedApp;
}

export async function resetDatabase() {
  await sequelize.query(`
    TRUNCATE TABLE
      note_revisions, notes, tasks, task_occurrences, projects, inbox_items,
      origin_links, resources, calendar_events, calendar_events_exceptions,
      calendar_feeds, push_subscriptions, reminder_deliveries, ai_drafts,
      change_log, mutation_receipts, import_jobs, export_jobs, areas, users
    RESTART IDENTITY CASCADE
  `);
}

export interface TestUser {
  token: string;
  user: any;
  agent: request.SuperAgentTest;
}

let counter = 0;

export async function createUser(overrides: { email?: string; password?: string; name?: string } = {}): Promise<TestUser> {
  const app = await getApp();
  counter += 1;
  const email = overrides.email || `user${counter}-${Date.now()}@example.com`;
  const password = overrides.password || 'password123';
  const res = await request(app).post('/api/v1/workbench/auth/register').send({ email, password, name: overrides.name || `用户${counter}` });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body.token as string;
  return { token, user: res.body.user, agent: request.agent(app) };
}

export function api(app: Express, token: string) {
  const wrap = (method: 'get' | 'post' | 'patch' | 'delete', url: string, body?: unknown) => {
    const req = (request(app) as any)[method](url).set('Authorization', `Bearer ${token}`);
    return body === undefined ? req : req.send(body as any);
  };
  return {
    get: (url: string) => wrap('get', url),
    post: (url: string, body?: unknown) => wrap('post', url, body),
    patch: (url: string, body?: unknown) => wrap('patch', url, body),
    del: (url: string) => wrap('delete', url),
  };
}

export function isoDate(date: Date) {
  // 按账号默认时区（Asia/Shanghai，注册默认值）取自然日。
  // 不能用 toISOString（UTC 口径）：CST 0 点之后 UTC 日期落后一天，
  // `today` 与服务端「今天」错位，/today 与 defer_until 用例必挂
  // （2026-12-06 00:37 实测挂 3 条：AC-06、延后显示、AC-35 场景）。
  // 测试套件整体假设 CST；显式跨时区用例（AC-19 夏令时）自带固定日期，不走这里。
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDaysString(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
