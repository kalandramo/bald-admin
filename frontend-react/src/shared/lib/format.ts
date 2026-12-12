const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 })

const WEEKDAYS = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六"
] as const

export function formatInt(value: number): string {
  return integer.format(value)
}

/** ratio 是 0..1 的比例 */
export function formatPercent(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits)}%`
}

function timeParts(ms: number): [Date, string, string, string] {
  const date = new Date(ms)
  return [
    date,
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ]
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/** 21:58:04 */
export function formatTime(ms: number): string {
  const [, h, m, s] = timeParts(ms)
  return `${h}:${m}:${s}`
}

/** 2026-12-11 21:58:04 */
export function formatDateTime(ms: number): string {
  const [date, h, m, s] = timeParts(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${h}:${m}:${s}`
}

/** 2026年12月11日 周五 */
export function formatClockDate(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()] ?? ""}`
}

/** 2006-01-02 → 01-02 */
export function formatShortDate(date: string): string {
  return date.slice(5)
}

export function formatLatency(ms: number): string {
  return ms < 1000
    ? `${ms} ms`
    : `${(ms / 1000).toFixed(2)} s`
}

export interface Delta {
  /** previous 为 0 时算不出比例 */
  readonly ratio: number | null
}

export function toDelta(current: number, previous: number): Delta {
  return {
    ratio: previous === 0
      ? null
      : (current - previous) / previous
  }
}

export function formatDelta(delta: Delta): string {
  if (delta.ratio === null) {
    return "—"
  }
  const sign = delta.ratio > 0
    ? "+"
    : delta.ratio < 0
      ? "−"
      : "±"
  return `${sign}${Math.abs(delta.ratio * 100).toFixed(1)}%`
}
