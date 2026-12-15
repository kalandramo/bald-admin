import { afterEach, describe, expect, it, vi } from "vitest"
import { startNotificationStream } from "./notification-stream"

/**
 * 站内信推送流的接线判据。此文件此前零覆盖、零调用（一期建的地基，二期没接上页面）。
 *
 * 钉三条改动中易破的性质：
 *  1. token 只走请求头，绝不进 URL（用 EventSource 就得把 JWT 塞查询参数，URL 会落进
 *     访问日志，等于把会话凭据写字面量存盘）——这是本层存在的理由。
 *  2. stream 参数被 URL 编码。
 *  3. stop() 必须 abort：连接不关会累积，浏览器同源 HTTP/1.1 约 6 条连接就卡死整页。
 */

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

interface FakeStream {
  readonly calls: { url: string, init: RequestInit }[]
  readonly enqueue: (chunk: string) => void
  readonly close: () => void
}

function stubFetch(status = 200): FakeStream {
  const calls: { url: string, init: RequestInit }[] = []
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const decoder = new TextEncoder()
  const fetchMock = vi.fn((url: unknown, init: unknown) => {
    calls.push({
      url: String(url),
      init: init as RequestInit
    })
    return Promise.resolve(new Response(new ReadableStream<Uint8Array>({
      start: c => controller = c,
      cancel: () => undefined
    }), { status }))
  })
  globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch
  return {
    calls,
    enqueue: chunk => controller.enqueue(decoder.encode(chunk)),
    close: () => controller.close()
  }
}

const settle = async (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

function frame(overrides: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({
    id: "r1",
    message_id: "m1",
    recipient_user_id: "u-alice",
    title: "标题",
    content: "正文",
    status: "UNREAD",
    created_at: 1797304731,
    ...overrides
  })}\nevent: notification\n\n`
}

describe("startNotificationStream", () => {
  it("token 走 Authorization 头，不进 URL", async () => {
    const stream = stubFetch()
    const stop = startNotificationStream({
      baseUrl: "http://127.0.0.1:8090",
      streamId: "u-alice",
      token: "SECRET-JWT-VALUE",
      onNotification: () => undefined
    })
    await settle()

    const url = stream.calls[0]?.url ?? ""
    expect(url).toBe("http://127.0.0.1:8090/events?stream=u-alice")
    // 凭据落进 URL 就是泄漏：既断言不含值，也断言不含参数名
    expect(url).not.toContain("SECRET-JWT-VALUE")
    expect(url.toLowerCase()).not.toContain("token")
    expect((stream.calls[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer SECRET-JWT-VALUE")
    stop()
  })

  it("stream id 含特殊字符时被 URL 编码（不被解析成额外查询参数）", async () => {
    const stream = stubFetch()
    const stop = startNotificationStream({
      baseUrl: "http://h:1",
      streamId: "a/b?c=d",
      token: "t",
      onNotification: () => undefined
    })
    await settle()
    expect(stream.calls[0]?.url).toBe("http://h:1/events?stream=a%2Fb%3Fc%3Dd")
    stop()
  })

  it("收到的帧回调出去，且状态按 connecting → open 顺序", async () => {
    const stream = stubFetch()
    const states: string[] = []
    const seen: unknown[] = []
    const stop = startNotificationStream({
      baseUrl: "http://h:1",
      streamId: "u1",
      token: "t",
      onNotification: p => seen.push(p),
      onState: s => states.push(s)
    })
    await settle()
    stream.enqueue(frame())
    await settle()

    expect(seen).toHaveLength(1)
    expect((seen[0] as { title: string }).title).toBe("标题")
    expect(states).toEqual(["connecting", "open"])
    stop()
  })

  it("非 2xx（未启用 SSE / 401）只置 closed 且不重试", async () => {
    const stream = stubFetch(403)
    const states: string[] = []
    const stop = startNotificationStream({
      baseUrl: "http://h:1",
      streamId: "u1",
      token: "t",
      onNotification: () => undefined,
      onState: s => states.push(s)
    })
    await settle()
    await settle()
    expect(states).toEqual(["connecting", "closed"])
    expect(stream.calls).toHaveLength(1) // 没有重连打点
    stop()
  })

  it("stop 幂等且会 abort；已 stop 后到达的帧不再回调", async () => {
    const stream = stubFetch()
    const seen: unknown[] = []
    let aborted = false
    const stop = startNotificationStream({
      baseUrl: "http://h:1",
      streamId: "u1",
      token: "t",
      onNotification: p => seen.push(p)
    })
    await settle()
    const init = stream.calls[0]?.init as RequestInit & { signal: AbortSignal }
    init.signal.addEventListener("abort", () => aborted = true)

    stop()
    stop() // 二次调用不应抛、不应重复置状态
    expect(aborted).toBe(true)

    stream.enqueue(frame())
    await settle()
    expect(seen).toHaveLength(0)
  })
})
