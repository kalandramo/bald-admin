export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount
}

export function easeOutExpo(t: number): number {
  return t >= 1
    ? 1
    : 1 - 2 ** (-10 * t)
}

/** 把数值向上取到 1 / 2 / 5 × 10^n，坐标轴刻度才是整数 */
export function niceCeil(value: number): number {
  if (value <= 1) {
    return 1
  }
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const normalized = value / magnitude
  const step = normalized <= 1
    ? 1
    : normalized <= 2
      ? 2
      : normalized <= 5
        ? 5
        : 10
  return step * magnitude
}
