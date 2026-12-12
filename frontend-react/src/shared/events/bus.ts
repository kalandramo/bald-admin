import type { AuditEvent } from "@/shared/api/domain"

/**
 * 极简事件总线：数据源把新到的审计事件发出来，3D 场景等「只关心有没有新事件、
 * 不想触发重渲染」的消费者在这里订阅。
 */
export type EventListener = (events: readonly AuditEvent[]) => void

const listeners = new Set<EventListener>()

export function publishEvents(events: readonly AuditEvent[]): void {
  if (events.length === 0) {
    return
  }
  for (const listener of listeners) {
    listener(events)
  }
}

export function subscribeEvents(listener: EventListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
