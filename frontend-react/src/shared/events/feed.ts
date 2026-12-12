import type { AuditEvent } from "@/shared/api/domain"
import { create } from "zustand"

/** 事件流最多保留的条数，更早的从尾部丢弃，常驻页面不涨内存 */
export const FEED_LIMIT = 60

export interface FeedState {
  /** 新的在前 */
  readonly events: readonly AuditEvent[]
  /** 累计并入过多少条（含已丢弃的） */
  readonly totalSeen: number
  readonly lastEventAt: number | null
}

export const useFeed = create<FeedState>()(() => ({
  events: [],
  totalSeen: 0,
  lastEventAt: null
}))

/**
 * 把一批事件并入事件流，按 id 去重，返回确实是新来的那几条。
 * 去重、截断、计数在同一次 setState 里完成——两个数据源同时灌批次时
 * 不会出现「都以为对方没并入」或「同一条计两次」。
 */
export function mergeFeed(incoming: readonly AuditEvent[]): readonly AuditEvent[] {
  let fresh: readonly AuditEvent[] = []
  useFeed.setState((state) => {
    const known = new Set(state.events.map(event => event.id))
    fresh = incoming.filter(event => !known.has(event.id))
    if (fresh.length === 0) {
      return state
    }
    return {
      events: [
        ...fresh,
        ...state.events
      ].slice(0, FEED_LIMIT),
      totalSeen: state.totalSeen + fresh.length,
      lastEventAt: Date.now()
    }
  })
  return fresh
}

export function resetFeed(): void {
  useFeed.setState({ events: [], totalSeen: 0, lastEventAt: null })
}
