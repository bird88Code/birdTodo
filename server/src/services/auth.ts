import bcrypt from 'bcryptjs';
import { Area, Project, Task, Note, InboxItem, CalendarEvent, User } from '../db/models';
import { ApiError } from '../lib/errors';
import { issueSessionToken } from '../lib/auth';
import { Ctx } from './base';

export interface SafeUser {
  id: number;
  email: string;
  name: string;
  timezone: string;
  weekStart: number;
  locale: string;
  notificationPrefs: Record<string, unknown>;
}

export function serializeUser(user: any): SafeUser {
  return {
    id: user.get('id') as number,
    email: user.get('email') as string,
    name: user.get('name') as string,
    timezone: user.get('timezone') as string,
    weekStart: user.get('weekStart') as number,
    locale: user.get('locale') as string,
    notificationPrefs: (user.get('notificationPrefs') as Record<string, unknown>) || {},
  };
}

export async function register(input: { email: string; password: string; name?: string; timezone?: string }) {
  const email = input.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw ApiError.validation({ email: '邮箱格式不正确' });
  if (!input.password || input.password.length < 8) throw ApiError.validation({ password: '密码至少 8 位' });

  const existing = await User.findOne({ where: { email } });
  if (existing) throw ApiError.conflict('该邮箱已注册');

  const user = await User.create({
    email,
    name: input.name?.trim() || email.split('@')[0],
    passwordHash: await bcrypt.hash(input.password, 10),
    timezone: input.timezone || 'Asia/Shanghai',
  });
  return { user: serializeUser(user), token: issueSessionToken(user.get('id') as number) };
}

export async function login(input: { email: string; password: string }) {
  const email = input.email?.trim().toLowerCase();
  const user = await User.findOne({ where: { email } });
  if (!user) throw ApiError.unauthorized('邮箱或密码不正确');
  const ok = await bcrypt.compare(input.password || '', user.get('passwordHash') as string);
  if (!ok) throw ApiError.unauthorized('邮箱或密码不正确');
  return { user: serializeUser(user), token: issueSessionToken(user.get('id') as number) };
}

export async function updateProfile(
  ctx: Ctx,
  input: { name?: string; timezone?: string; weekStart?: number; locale?: string; notificationPrefs?: Record<string, unknown> }
) {
  const user = await User.findByPk(ctx.userId);
  if (!user) throw ApiError.notFound('账号不存在');
  const payload: any = {};
  if (input.name !== undefined) payload.name = input.name;
  if (input.timezone !== undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: input.timezone });
      payload.timezone = input.timezone;
    } catch {
      throw ApiError.validation({ timezone: '时区名称不合法，例如 Asia/Shanghai' });
    }
  }
  if (input.weekStart !== undefined) {
    if (![0, 1].includes(input.weekStart)) throw ApiError.validation({ weekStart: '周起始日只能是周日或周一' });
    payload.weekStart = input.weekStart;
  }
  if (input.locale !== undefined) payload.locale = input.locale;
  if (input.notificationPrefs !== undefined) payload.notificationPrefs = input.notificationPrefs;
  await user.update(payload);
  return serializeUser(user);
}

export async function changePassword(ctx: Ctx, input: { current: string; next: string }) {
  const user = await User.findByPk(ctx.userId);
  if (!user) throw ApiError.notFound('账号不存在');
  const ok = await bcrypt.compare(input.current || '', user.get('passwordHash') as string);
  if (!ok) throw ApiError.validation({ current: '当前密码不正确' });
  if (!input.next || input.next.length < 8) throw ApiError.validation({ next: '新密码至少 8 位' });
  await user.update({ passwordHash: await bcrypt.hash(input.next, 10) });
  return { updated: true };
}

/** 账号数据统计，设置页与备份页共用 */
export async function accountSummary(ctx: Ctx) {
  const [projects, tasks, notes, inbox, events, areas] = await Promise.all([
    Project.count({ where: { userId: ctx.userId } }),
    Task.count({ where: { userId: ctx.userId } }),
    Note.count({ where: { userId: ctx.userId } }),
    InboxItem.count({ where: { userId: ctx.userId } }),
    CalendarEvent.count({ where: { userId: ctx.userId } }),
    Area.count({ where: { userId: ctx.userId } }),
  ]);
  return { projects, tasks, notes, inbox, events, areas };
}

export async function listAreas(ctx: Ctx) {
  const rows = await Area.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] });
  return { items: rows.map((r) => ({ id: r.get('id'), name: r.get('name') })) };
}

export async function createArea(ctx: Ctx, name: string) {
  if (!name?.trim()) throw ApiError.validation({ name: '领域名称必填' });
  const area = await Area.create({ userId: ctx.userId, name: name.trim() });
  return { id: area.get('id'), name: area.get('name') };
}
