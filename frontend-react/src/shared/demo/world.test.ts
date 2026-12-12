import { describe, expect, it } from "vitest"
import { createDemoWorld } from "./world"

const FIXED_NOW = Date.parse("2026-12-11T12:00:00")

function makeWorld(seed = 1000) {
  return createDemoWorld({
    seed,
    now: () => FIXED_NOW
  })
}

describe("演示世界的一致性", () => {
  it("同种子生成同样的世界", () => {
    const a = makeWorld()
    const b = makeWorld()
    expect(a.overview()).toEqual(b.overview())
    expect(JSON.stringify(a.recentEvents(10))).toEqual(JSON.stringify(b.recentEvents(10)))
  })

  it("概览的今日登录与趋势末点同源", () => {
    const world = makeWorld()
    const trend = world.loginTrend(7)
    expect(trend.at(-1)?.count).toBe(world.overview().todayLogins)
    expect(trend).toHaveLength(7)
  })

  it("事件按时间倒序、id 单调", () => {
    const events = makeWorld().recentEvents(40)
    expect(events.length).toBeGreaterThan(10)
    for (let i = 1; i < events.length; i += 1) {
      expect((events[i]?.time ?? 0)).toBeLessThanOrEqual(events[i - 1]?.time ?? 0)
      expect(Number(events[i]?.id)).toBeLessThan(Number(events[i - 1]?.id))
    }
  })

  it("新登录推进今日计数与结果分布", async () => {
    const world = createDemoWorld({
      seed: 42,
      now: () => FIXED_NOW,
      tickMs: [10, 20]
    })
    const beforeOverview = world.overview()
    const beforeStatus = world.loginStatus().reduce((acc, item) => acc + item.count, 0)
    let sawLogin = false
    world.start()
    await new Promise<void>((resolve) => {
      const off = world.subscribe((event) => {
        if (event.category === "login") {
          sawLogin = true
          off()
          resolve()
        }
      })
    })
    world.stop()
    expect(sawLogin).toBe(true)
    expect(world.overview().todayLogins).toBe(beforeOverview.todayLogins + 1)
    expect(world.loginStatus().reduce((acc, item) => acc + item.count, 0)).toBe(beforeStatus + 1)
  })
})

describe("演示游标分页", () => {
  it("翻页无重叠，结果按条件过滤", () => {
    const world = makeWorld()
    const first = world.auditPage({ result: "deny" }, null, 5)
    const ids = new Set(first.events.map(event => event.id))
    expect(first.events.every(event => event.result === "deny")).toBe(true)
    expect(first.nextToken).not.toBeNull()
    const second = world.auditPage({ result: "deny" }, first.nextToken, 5)
    expect(second.events.every(event => event.result === "deny")).toBe(true)
    for (const event of second.events) {
      expect(ids.has(event.id)).toBe(false)
    }
  })

  it("翻页期间有新事件进入也不会重复或漏行（id 锚点游标）", async () => {
    const world = createDemoWorld({
      seed: 5,
      now: () => FIXED_NOW,
      tickMs: [1, 2]
    })
    const first = world.auditPage({}, null, 10)
    const firstIds = new Set(first.events.map(event => event.id))
    world.start()
    await new Promise(resolve => setTimeout(resolve, 40))
    world.stop()
    const second = world.auditPage({}, first.nextToken, 10)
    for (const event of second.events) {
      expect(firstIds.has(event.id)).toBe(false)
      expect(Number(event.id)).toBeLessThan(Number(first.events.at(-1)?.id))
    }
  })

  it("翻到尽头 nextToken 为 null", () => {
    const world = makeWorld()
    let token: string | null = null
    let guard = 0
    do {
      const page = world.auditPage({ subject: "scheduler" }, token, 100)
      token = page.nextToken
      guard += 1
      expect(guard).toBeLessThan(200)
    }
    while (token !== null)
  })
})
