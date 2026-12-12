import type { AuditEvent } from "@/shared/api/domain"
import { beforeEach, describe, expect, it } from "vitest"
import { FEED_LIMIT, mergeFeed, resetFeed, useFeed } from "./feed"

function event(id: string): AuditEvent {
  return {
    id,
    time: Date.parse("2026-12-11T10:00:00Z") + Number(id),
    tenantId: "t",
    subject: "admin",
    object: "user",
    action: "list",
    result: "allow",
    error: "",
    ip: "10.0.0.1",
    userAgent: "",
    requestId: "",
    traceId: "",
    category: "operation"
  }
}

describe("事件流并入", () => {
  beforeEach(() => {
    resetFeed()
  })

  it("按 id 去重，批次本身按时序前置（调用方保证批次内倒序）", () => {
    expect(mergeFeed([
      event("3"),
      event("2")
    ]).map(e => e.id)).toEqual(["3", "2"])
    const repeated = mergeFeed([
      event("4"),
      event("3")
    ])
    expect(repeated.map(e => e.id)).toEqual(["4"])
    expect(useFeed.getState().events.map(e => e.id)).toEqual(["4", "3", "2"])
  })

  it("重复并入不改变流，也不计数", () => {
    mergeFeed([
      event("5")
    ])
    const seen = useFeed.getState().totalSeen
    expect(mergeFeed([
      event("5")
    ])).toHaveLength(0)
    expect(useFeed.getState().totalSeen).toBe(seen)
  })

  it("超过上限的旧事件被丢弃，totalSeen 仍累计", () => {
    const many = Array.from({ length: FEED_LIMIT + 10 }, (_, index) => event(String(index)))
    mergeFeed(many)
    const state = useFeed.getState()
    expect(state.events).toHaveLength(FEED_LIMIT)
    expect(state.totalSeen).toBe(FEED_LIMIT + 10)
  })
})
