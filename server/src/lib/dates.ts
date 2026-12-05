import { dayjs, tzOf, zonedDayEnd, zonedDayStart } from './time';

export interface DateInput {
  date?: string | null;
  time?: string | null;
}

export type DateField = 'start_date' | 'due_date' | 'defer_until' | 'reminder_at' | 'event_start' | 'event_end';

/**
 * 将界面输入转成 UTC 时刻：
 * - YYYY-MM-DD 全日在 start_* 取当日 00:00，在 due_* 取当日 23:59:59.999（沿用上游语义）
 * - 带时间则取该时区的具体时刻
 * - 已是 ISO 字符串（含 Z 或偏移）按其自身时刻
 */
export function parseDateValue(
  value: unknown,
  tz: string | null | undefined,
  field: DateField
): { value: Date | null; hasTime: boolean } {
  if (value === null || value === undefined || value === '') return { value: null, hasTime: false };

  if (typeof value === 'object') {
    const obj = value as DateInput;
    if (!obj.date) return { value: null, hasTime: false };
    if (obj.time) {
      const dt = dayjs.tz(`${obj.date.slice(0, 10)} ${obj.time.slice(0, 5)}`, tzOf(tz));
      return { value: dt.toDate(), hasTime: true };
    }
    return { value: wholeDay(obj.date, tz, field), hasTime: false };
  }

  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { value: wholeDay(raw, tz, field), hasTime: false };
  }
  // 带时间的信息：2026-12-05T09:30:00 视为账号时区；带 Z/偏移按实际时刻
  if (/T\d{2}:\d{2}/.test(raw)) {
    const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/.test(raw);
    const dt = hasOffset ? dayjs(raw) : dayjs.tz(raw, tzOf(tz));
    return { value: dt.toDate(), hasTime: true };
  }
  const fallback = dayjs(raw);
  return { value: fallback.isValid() ? fallback.toDate() : null, hasTime: false };
}

function wholeDay(dateStr: string, tz: string | null | undefined, field: DateField): Date {
  if (field === 'due_date' || field === 'event_end') return zonedDayEnd(dateStr, tz);
  return zonedDayStart(dateStr, tz);
}

/** 时间范围：前闭后开，按账号时区的自然日 */
export function rangeBounds(fromDate: string, toDateExclusive: string, tz: string | null | undefined) {
  return {
    from: zonedDayStart(fromDate, tz),
    to: zonedDayStart(toDateExclusive, tz),
  };
}

export function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dayjs(value).isValid();
}

export function shiftDateRange(date: string, days: number): string {
  return dayjs(date).add(days, 'day').format('YYYY-MM-DD');
}

export function monthGrid(date: string, weekStart = 1) {
  const base = dayjs(date);
  const firstOfMonth = base.startOf('month');
  const offset = (firstOfMonth.day() - weekStart + 7) % 7;
  const gridStart = firstOfMonth.subtract(offset, 'day');
  const days: string[] = [];
  for (let i = 0; i < 42; i += 1) days.push(gridStart.add(i, 'day').format('YYYY-MM-DD'));
  return days;
}

export function weekDates(date: string, weekStart = 1): string[] {
  const base = dayjs(date);
  const offset = (base.day() - weekStart + 7) % 7;
  const start = base.subtract(offset, 'day');
  return Array.from({ length: 7 }, (_, i) => start.add(i, 'day').format('YYYY-MM-DD'));
}
