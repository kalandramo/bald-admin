import type { Server } from "node:http"
import { createServer } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { z } from "zod"
import { ApiFailure, createHttpClient } from "./http"

const okSchema = z.object({
  ok: z.boolean()
})

let server: Server
let baseUrl = ""
const authSeen: (string | undefined)[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    authSeen.push(req.headers.authorization)
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    if (url.pathname === "/ok") {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ ok: true }))
    } else if (url.pathname === "/echo-query") {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({
        ok: true,
        paging_page_size: url.searchParams.get("paging.page_size")
      }))
    } else if (url.pathname === "/unauthenticated") {
      res.writeHead(401, { "content-type": "application/json" })
      res.end(JSON.stringify({
        code: 16,
        message: "missing token",
        details: [
          { "@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "auth/missing_token" }
        ]
      }))
    } else if (url.pathname === "/broken-contract") {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ ok: "yes" }))
    } else if (url.pathname === "/slow") {
      setTimeout(() => {
        res.writeHead(200)
        res.end("{}")
      }, 500)
    } else {
      res.writeHead(500)
      res.end()
    }
  })
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address()
  if (address === null || typeof address === "string") {
    throw new Error("test server did not bind a port")
  }
  baseUrl = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

describe("hTTP 客户端", () => {
  it("成功响应经 schema 校验后返回", async () => {
    const client = createHttpClient(() => "token-abc", { baseUrl })
    await expect(client({ path: "/ok", schema: okSchema })).resolves.toEqual({ ok: true })
    expect(authSeen.at(-1)).toBe("Bearer token-abc")
  })

  it("点号分页参数原样进 query", async () => {
    const client = createHttpClient(() => null, { baseUrl })
    const wire = await client({
      path: "/echo-query",
      query: { "paging.page_size": 30 },
      schema: okSchema.extend({
        paging_page_size: z.string().nullable()
      })
    })
    expect(wire.paging_page_size).toBe("30")
  })

  it("401 错误带 reason 供程序化分支", async () => {
    const client = createHttpClient(() => null, { baseUrl })
    const failure = await client({ path: "/unauthenticated", schema: okSchema }).catch(error => error)
    expect(failure).toBeInstanceOf(ApiFailure)
    expect(failure.detail).toEqual({
      kind: "http",
      status: 401,
      message: "missing token",
      reason: "auth/missing_token"
    })
  })

  it("响应形状不符契约时报 contract 错误", async () => {
    const client = createHttpClient(() => null, { baseUrl })
    const failure = await client({ path: "/broken-contract", schema: okSchema }).catch(error => error)
    expect(failure.detail.kind).toBe("contract")
    expect(String(failure.detail.message)).toContain("ok")
  })

  it("超时归为 network 失败", async () => {
    const client = createHttpClient(() => null, { baseUrl })
    const failure = await client({ path: "/slow", schema: okSchema, timeoutMs: 50 }).catch(error => error)
    expect(failure.detail.kind).toBe("network")
  })

  it("后端不可达时归为 network 失败", async () => {
    const client = createHttpClient(() => null, { baseUrl: "http://127.0.0.1:1" })
    const failure = await client({ path: "/ok", schema: okSchema, timeoutMs: 200 }).catch(error => error)
    expect(failure.detail.kind).toBe("network")
  })
})
