import type { AuditRecordWire } from "./contract"
import { describe, expect, it } from "vitest"
import { z } from "zod"
import { auditListSchema, overviewSchema } from "./contract"
import { toAuditEvent, toAuditPage, toOverview } from "./mapping"

describe("契约解析", () => {
  it("protojson 省略零值字段时补默认", () => {
    const wire = overviewSchema.parse({ user_count: 7 })
    expect(toOverview(wire)).toEqual({
      userCount: 7,
      roleCount: 0,
      todayLogins: 0,
      todayOperations: 0
    })
  })

  it("拒绝与契约不符的响应", () => {
    expect(overviewSchema.safeParse({ user_count: "many" }).success).toBe(false)
  })
})

const minimal: AuditRecordWire = {
  id: "42",
  tenant_id: "",
  category: "",
  subject: "",
  object: "",
  action: "",
  result: "",
  error: "",
  ip_address: "",
  user_agent: "",
  request_id: "",
  trace_id: "",
  http_method: "",
  path: "",
  status_code: 0,
  latency_ms: 0,
  session_id: "",
  mfa_status: "",
  table_name: "",
  data_source: "",
  db_user: "",
  sql_text: "",
  affected_rows: 0,
  target_type: "",
  target_id: "",
  old_value: "",
  new_value: "",
  time: undefined
}

describe("审计记录映射", () => {
  it("未知分类落到 unknown，时间缺失为 null", () => {
    const event = toAuditEvent(minimal)
    expect(event.category).toBe("unknown")
    expect(event.result).toBe("unknown")
    expect(event.time).toBeNull()
  })

  it("api 类只有带 HTTP 方法时才生成 http 信息", () => {
    const withHttp = toAuditEvent({
      ...minimal,
      category: "api",
      http_method: "GET",
      path: "/v1/user",
      status_code: 200,
      latency_ms: 12
    })
    if (withHttp.category !== "api") {
      throw new Error("expected api category")
    }
    expect(withHttp.http).toEqual({
      method: "GET",
      path: "/v1/user",
      statusCode: 200,
      latencyMs: 12
    })
    const without = toAuditEvent({ ...minimal, category: "api" })
    expect(without.category === "api" && without.http).toBe(null)
  })

  it("login 类携带会话与 MFA 字段", () => {
    const event = toAuditEvent({
      ...minimal,
      category: "login",
      session_id: "s-1",
      mfa_status: "verified",
      time: "2026-12-11T10:00:00Z"
    })
    expect(event.category === "login" && event.sessionId).toBe("s-1")
    expect(event.time).toBe(Date.parse("2026-12-11T10:00:00Z"))
  })
})

describe("审计分页", () => {
  it("total 是字符串数字，next_token 空串视为没有下一页", () => {
    const wire = auditListSchema.parse({
      items: [minimal],
      meta: { total: "1204", next_token: "" }
    })
    const page = toAuditPage(wire)
    expect(page.total).toBe(1204)
    expect(page.nextToken).toBeNull()
  })

  it("缺 meta 时不报错", () => {
    const wire = auditListSchema.parse({ items: [] })
    expect(toAuditPage(wire)).toEqual({ events: [], nextToken: null, total: null })
  })

  it("非法记录整批拒绝（边界校验而非静默容忍）", () => {
    const schema = z.array(auditListSchema)
    expect(schema.safeParse([
      {
        items: [
          { id: 1 }
        ]
      }
    ]).success).toBe(false)
  })
})
