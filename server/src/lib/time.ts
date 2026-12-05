import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export const DEFAULT_TZ = 'Asia/Shanghai';

export function tzOf(timezoneName?: string | null): string {
  if (!timezoneName) return DEFAULT_TZ;
  try {
    // dayjs.tz 会在非法时区时抛错
    dayjs().tz(timezoneName);
    return timezoneName;
  } catch {
    return DEFAULT_TZ;
  }
}

/** 账号时区中的今天，YYYY-MM-DD */
export function todayInTz(tz?: string | null): string {
  return dayjs().tz(tzOf(tz)).format('YYYY-MM-DD');
}

/** 本地自然日 00:00 对应的 UTC 时刻 */
export function zonedDayStart(dateStr: string, tz?: string | null): Date {
  return dayjs.tz(`${dateStr} 00:00:00`, tzOf(tz)).toDate();
}

/** 本地自然日 23:59:59.999 对应的 UTC 时刻（上游 due_has_time=false 时使用） */
export function zonedDayEnd(dateStr: string, tz?: string | null): Date {
  return dayjs.tz(`${dateStr} 23:59:59.999`, tzOf(tz)).toDate();
}

export function zonedDateTime(dateStr: string, timeStr: string, tz?: string | null): Date {
  return dayjs.tz(`${dateStr} ${timeStr}`, tzOf(tz)).toDate();
}

export function formatInTz(value: Date | string, tz?: string | null, fmt = 'YYYY-MM-DD'): string {
  return dayjs(value).tz(tzOf(tz)).format(fmt);
}

export function formatTimeInTz(value: Date | string, tz?: string | null): string {
  return dayjs(value).tz(tzOf(tz)).format('HH:mm');
}

/** 某一时刻在账号时区中的自然日 */
export function dayKey(value: Date | string, tz?: string | null): string {
  return formatInTz(value, tz, 'YYYY-MM-DD');
}

export function minutesBetween(a: Date | string, b: Date | string): number {
  return Math.round((dayjs(b).valueOf() - dayjs(a).valueOf()) / 60000);
}

export function addMinutes(value: Date | string, minutes: number): Date {
  return dayjs(value).add(minutes, 'minute').toDate();
}

/** 提醒偏移：当时 / 10m / 1h / 1d / at:<ISO> */
export function resolveReminderAt(
  offset: string | null | undefined,
  baseDate: Date | null,
  explicitAt?: Date | null
): Date | null {
  if (!offset) return explicitAt ?? null;
  if (offset === 'at') return explicitAt ?? null;
  if (!baseDate) return explicitAt ?? null;
  switch (offset) {
    case '0':
    case 'on_time':
      return baseDate;
    case '10m':
      return addMinutes(baseDate, -10);
    case '1h':
      return addMinutes(baseDate, -60);
    case '1d':
      return addMinutes(baseDate, -1440);
    default: {
      const match = /^(\d+)m$/.exec(offset);
      if (match) return addMinutes(baseDate, -Number(match[1]));
      return explicitAt ?? null;
    }
  }
}

export { dayjs };
