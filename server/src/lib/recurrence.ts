/**
 * 日历日期的纯函数实现。全部以 YYYY-MM-DD 的自然日为输入输出，
 * 与时区相关的一刻由调用方用 dayjs.tz 换算，避免夏令时把日期算偏。
 */

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = 周日

export interface RecurrenceRule {
  type: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
  interval?: number | null;
  weekdays?: number[] | null;
  monthDay?: number | null; // -1 表示每月最后一天
  weekOfMonth?: number | null; // -1 表示最后一个，1..5
  weekday?: number | null;
  endDate?: string | null; // YYYY-MM-DD
  endCount?: number | null; // 累计完成 N 个实例后结束系列（由服务层计数，本文件不管）
  completionBased?: boolean;
}

const MAX_DAYS = 366 * 6;

export function toDateString(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export function parseDateParts(value: string) {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

export function dateFromString(value: string): Date {
  const { y, m, d } = parseDateParts(value);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(value: string, days: number): string {
  const dt = dateFromString(value);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toDateString(dt);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((dateFromString(b).getTime() - dateFromString(a).getTime()) / 86400000);
}

export function weekdayOf(value: string): number {
  return dateFromString(value).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 第 n 个星期几（weekOfMonth: 1..5，-1 表示最后一个）落在哪一天 */
function nthWeekdayOfMonth(year: number, month: number, weekday: number, weekOfMonth: number): number | null {
  const total = daysInMonth(year, month);
  if (weekOfMonth === -1) {
    const lastWeekday = new Date(Date.UTC(year, month - 1, total)).getUTCDay();
    let day = total - ((lastWeekday - weekday + 7) % 7);
    return day >= 1 ? day : null;
  }
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstMatch = 1 + ((weekday - firstWeekday + 7) % 7);
  const day = firstMatch + (weekOfMonth - 1) * 7;
  return day <= total ? day : null;
}

function monthsBetween(anchor: string, candidate: string): number {
  const a = parseDateParts(anchor);
  const c = parseDateParts(candidate);
  return (c.y - a.y) * 12 + (c.m - a.m);
}

export function matchesRule(rule: RecurrenceRule, candidate: string, anchor: string): boolean {
  if (rule.endDate && candidate > rule.endDate) return false;
  const interval = Math.max(1, rule.interval || 1);
  const parts = parseDateParts(candidate);

  switch (rule.type) {
    case 'daily':
      return daysBetween(anchor, candidate) % interval === 0;
    case 'weekdays': {
      const wd = weekdayOf(candidate);
      return wd >= 1 && wd <= 5 && daysBetween(anchor, candidate) % interval === 0;
    }
    case 'weekly': {
      const list = (rule.weekdays && rule.weekdays.length ? rule.weekdays : [weekdayOf(anchor)]).slice().sort();
      if (!list.includes(weekdayOf(candidate))) return false;
      // 以所在周对齐间隔
      const anchorWeekStart = addDays(anchor, -weekdayOf(anchor));
      const candidateWeekStart = addDays(candidate, -weekdayOf(candidate));
      const weeks = Math.round(daysBetween(anchorWeekStart, candidateWeekStart) / 7);
      return weeks % interval === 0;
    }
    case 'monthly': {
      const monthDiff = monthsBetween(anchor, candidate);
      if (monthDiff < 0 || monthDiff % interval !== 0) return false;
      if (rule.weekOfMonth != null && rule.weekday != null) {
        const day = nthWeekdayOfMonth(parts.y, parts.m, rule.weekday, rule.weekOfMonth);
        return day === parts.d;
      }
      const target = rule.monthDay ?? parseDateParts(anchor).d;
      if (target === -1) return parts.d === daysInMonth(parts.y, parts.m);
      // 每月 31 日：少于 31 天的月份默认跳过（除非规则选了最后一天）
      return parts.d === target;
    }
    case 'yearly': {
      const yearDiff = parts.y - parseDateParts(anchor).y;
      if (yearDiff < 0 || yearDiff % interval !== 0) return false;
      const a = parseDateParts(anchor);
      return parts.m === a.m && parts.d === a.d;
    }
    default:
      return false;
  }
}

/**
 * 从 after 之后（不含）找到下一个符合规则的日期。
 * rule.type === 'none' 返回 null。
 */
export function nextOccurrence(rule: RecurrenceRule, after: string, anchor: string): string | null {
  if (!rule || rule.type === 'none') return null;
  let cursor = after;
  for (let i = 0; i < MAX_DAYS; i += 1) {
    cursor = addDays(cursor, 1);
    if (rule.endDate && cursor > rule.endDate) return null;
    if (matchesRule(rule, cursor, anchor)) return cursor;
  }
  return null;
}

/** 列出 [from, to] 闭区间内命中的实例日期，最多 400 个。 */
export function occurrencesBetween(rule: RecurrenceRule, from: string, to: string, anchor: string): string[] {
  const out: string[] = [];
  if (!rule || rule.type === 'none') {
    return from <= anchor && anchor <= to ? [anchor] : [];
  }
  let cursor = addDays(from, -1);
  while (out.length < 400) {
    const next = nextOccurrence(rule, cursor, anchor);
    if (!next || next > to) break;
    if (next >= from) out.push(next);
    cursor = next;
  }
  return out;
}

/** 界面预览：接下来三次日期（含当前实例） */
export function nextThreeOccurrences(rule: RecurrenceRule, from: string, anchor: string): string[] {
  const out: string[] = [];
  if (!rule || rule.type === 'none') return out;
  let cursor = addDays(from, -1);
  for (let i = 0; i < 3; i += 1) {
    const next = nextOccurrence(rule, cursor, anchor);
    if (!next) break;
    out.push(next);
    cursor = next;
  }
  return out;
}
