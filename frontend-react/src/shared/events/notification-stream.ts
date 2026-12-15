import type { NotificationPayload } from "./sse"
import { parseNotification, parseSseChunk } from "./sse"

/**
 * 订阅站内信推送。
 *
 * 传输用 `fetch` + `ReadableStream`（不是 `EventSource`）——理由见 `sse.ts` 头注：
 * token 必须走 `Authorization` 头，不能落进 URL。
 *
 * **返回的 unsubscribe 必须被调用**：它 abort 掉请求，否则组件卸载后连接仍开着，
 * 浏览器对同源连接数有上限（HTTP/1.1 约 6 条），泄漏几次就把整个页面的请求卡死。
 */
export interface NotificationStreamOptions {
  /** SSE 服务的基地址，如 `<origin>` 或 `http://127.0.0.1:8090`；为空表示未配置 */
  readonly baseUrl: string
  /** 订阅流 = 当前用户 ID（后端要求 stream 与 token 主体一致） */
  readonly streamId: string
  readonly token: string
  readonly onNotification: (payload: NotificationPayload) => void
  /** 连接状态变化：连上 / 断开 / 出错。页面据此显示「实时推送」指示灯 */
  readonly onState?: (state: StreamState) => void
}

export type StreamState = "connecting" | "open" | "closed"
export type StreamStop = (() => void)

/**
 * 启动订阅。返回停止函数（幂等）。
 *
 * 失败语义：连不上（SSE 段未启用 / 401 / 网络）只把状态置 closed 并结束，**不重试**。
 * 不自动重连的理由：未启用 SSE 是常态（示例配置里该段默认整段注释掉），无脑重连
 * 会变成对不存在端点的持续打点；真要重连由页面提供显式入口。
 */
export function startNotificationStream(options: NotificationStreamOptions): StreamStop {
  const { baseUrl, streamId, token, onNotification, onState } = options
  const controller = new AbortController()
  let stopped = false

  const stop = (): void => {
    if (stopped) {
      return
    }
    stopped = true
    controller.abort()
    onState?.("closed")
  }

  void (async () => {
    onState?.("connecting")
    const url = `${baseUrl.replace(/\/$/, "")}/events?stream=${encodeURIComponent(streamId)}`
    let response: Response
    try {
      response = await fetch(url, {
        headers: {
          Accept: "text/event-stream",
          Authorization: `Bearer ${token}`
        },
        signal: controller.signal
      })
    } catch {
      onState?.("closed")
      return
    }
    if (!response.ok || response.body === null) {
      onState?.("closed")
      return
    }
    // 响应到手前调用方可能已经 stop()（快速挂载/卸载），此时不再报 open，
    // 也不该继续读——交给下面的循环检查收尾。
    if (!stopped) {
      onState?.("open")
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        buffer += decoder.decode(value, { stream: true })
        const { frames, rest } = parseSseChunk(buffer)
        buffer = rest
        for (const frame of frames) {
          // abort 与「本批已读出的帧」可能同时发生：调用方 stop() 之后，这一批里
          // 剩下的帧不该再回调——否则页面对已卸载的组件 setState。
          if (stopped) {
            return
          }
          const payload = parseNotification(frame)
          if (payload !== null) {
            onNotification(payload)
          }
        }
      }
    } catch {
      // abort 与真实断流都走这里：统一按 closed 收尾，不再重试
    } finally {
      if (!stopped) {
        stopped = true
        onState?.("closed")
      }
    }
  })()

  return stop
}
