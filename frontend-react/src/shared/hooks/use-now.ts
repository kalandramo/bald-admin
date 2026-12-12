import { useSyncExternalStore } from "react"

/**
 * 全页共用一个每秒走一格的时钟：顶栏时间、会话倒计时、「最近同步」都读它，
 * 而不是各自起定时器。
 */
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let current = Date.now()

function subscribe(callback: () => void): () => void {
  listeners.add(callback)
  timer ??= setInterval(() => {
    current = Date.now()
    for (const listener of listeners) {
      listener()
    }
  }, 1000)
  return () => {
    listeners.delete(callback)
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
}

function getSnapshot(): number {
  // 没人监听时定时器已停，现取一次避免返回陈旧值
  return timer === null
    ? Date.now()
    : current
}

/** 当前时间（epoch 毫秒），每秒更新一次 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot)
}
