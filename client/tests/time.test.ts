// @vitest-environment jsdom
/**
 * 客户端日期工具单测：ISO 时刻按账号时区回填 date 输入框。
 * 这是 deferUntil 回填 UTC 坑的回归保护（slice(0,10) 在东八区 0 点后拿错一天）。
 */
import { describe, expect, it } from 'vitest';
import { isoToDateInput } from '../src/lib/time';

describe('isoToDateInput（按账号时区取自然日）', () => {
  it('东八区 0 点整的 ISO 按上海取次日、按 UTC 取当天——两者必须不同', () => {
    // 2026-12-06T00:00+08:00 = 2026-12-05T16:00Z
    const iso = '2026-12-05T16:00:00.000Z';
    expect(isoToDateInput(iso, 'Asia/Shanghai')).toBe('2026-12-06');
    expect(isoToDateInput(iso, 'UTC')).toBe('2026-12-05');
  });

  it('带时刻的 ISO 按时区取所在自然日', () => {
    // 2026-12-06T01:30+08:00 = 2026-12-05T17:30Z
    expect(isoToDateInput('2026-12-05T17:30:00.000Z', 'Asia/Shanghai')).toBe('2026-12-06');
    expect(isoToDateInput('2026-12-05T17:30:00.000Z', 'America/New_York')).toBe('2026-12-05');
  });

  it('空值与非法输入返回空串', () => {
    expect(isoToDateInput(null, 'Asia/Shanghai')).toBe('');
    expect(isoToDateInput(undefined, 'Asia/Shanghai')).toBe('');
    expect(isoToDateInput('', 'Asia/Shanghai')).toBe('');
    expect(isoToDateInput('not-a-date', 'Asia/Shanghai')).toBe('');
  });
});
