export interface Random {
  /** [0, 1) 的均匀随机数 */
  next: () => number
  /** 闭区间整数 */
  int: (min: number, max: number) => number
  pick: <T>(items: readonly [T, ...T[]]) => T
  /** 按权重抽取，权重不需要归一化 */
  weighted: <T>(entries: readonly (readonly [T, number])[]) => T
  chance: (probability: number) => boolean
}

/** mulberry32：种子确定的小型 PRNG，让演示数据可复现 */
export function createRandom(seed: number): Random {
  let state = seed >>> 0

  const next = (): number => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => {
      const chosen = items[Math.floor(next() * items.length)]
      return chosen === undefined
        ? items[0]
        : chosen
    },
    weighted: (entries) => {
      const [first] = entries
      if (first === undefined) {
        throw new Error("weighted() needs at least one entry")
      }
      let total = 0
      for (const [, weight] of entries) {
        total += weight
      }
      let remaining = next() * total
      for (const entry of entries) {
        remaining -= entry[1]
        if (remaining < 0) {
          return entry[0]
        }
      }
      return first[0]
    },
    chance: probability => next() < probability
  }
}
