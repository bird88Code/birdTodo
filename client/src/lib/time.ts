/**
 * 客户端日期工具。服务端输出的时刻一律是 ISO（UTC），
 * 涉及「自然日」的展示与回填必须按账号时区换算——直接 slice(0,10)
 * 会踩 UTC 坑（东八区 0 点之后，UTC 日期还停在昨天）。
 */

/** ISO 时刻 → 账号时区的 YYYY-MM-DD（用于 date 输入框的回填）。无效输入返回空串。 */
export function isoToDateInput(iso: string | null | undefined, tz: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}
