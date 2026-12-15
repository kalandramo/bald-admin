/**
 * SSE 帧解析（纯函数，无副作用、不碰网络）。
 *
 * 为什么手写而不是用 `EventSource`：本仓 SSE 面的鉴权读 `Authorization` 头或
 * `?token=` 查询参数（框架 `DefaultTokenExtractor`）。`EventSource` 不能设请求头，
 * 只能把 JWT 塞进 URL——而 URL 会进访问日志/网关日志，等于把会话凭据写字面量
 * 落在磁盘上。所以这里用 `fetch` + `ReadableStream` 自己解析，token 走 header。
 *
 * 格式按 WHATWG SSE 的最小实现：字段行 `field: value`，空行结束一帧，
 * 不支持 `retry` / 自定义多行合并之外的扩展（本仓服务端只发 id/data/event）。
 */
export interface SseFrame {
  readonly id: string
  readonly event: string
  readonly data: string
}

export interface SseParseResult {
  /** 本次解析出的完整帧（按到达顺序） */
  readonly frames: readonly SseFrame[]
  /** 尚未凑成完整帧的残余文本，交给下一次解析拼 */
  readonly rest: string
}

/** 帧分隔符：规范是空行，实际可能是 LF 也可能是 CRLF（网关会改写行尾）。 */
const SEPARATORS = ["\r\n\r\n", "\n\n"] as const

/** 找到最早出现的帧分隔符；没有则返回 -1 与其长度 0 */
function findSeparator(buffer: string): { at: number, length: number } {
  let at = -1
  let length = 0
  for (const sep of SEPARATORS) {
    const idx = buffer.indexOf(sep)
    if (idx < 0) {
      continue
    }
    if (at < 0 || idx < at) {
      at = idx
      length = sep.length
    }
  }
  return { at, length }
}

/** 解析一个文本块：返回完整帧 + 残余 */
export function parseSseChunk(buffer: string): SseParseResult {
  const frames: SseFrame[] = []
  let rest = buffer

  for (;;) {
    const { at, length } = findSeparator(rest)
    if (at < 0) {
      break
    }
    const block = rest.slice(0, at)
    rest = rest.slice(at + length)
    const frame = parseFrame(block)
    if (frame !== null) {
      frames.push(frame)
    }
  }

  return { frames, rest }
}

function parseFrame(block: string): SseFrame | null {
  let id = ""
  let event = ""
  const dataLines: string[] = []

  for (const raw of block.split("\n")) {
    const line = raw.replace(/\r$/, "")
    if (line === "" || line.startsWith(":")) {
      // 空行不会出现在帧内部（它已经是分隔符）；`:` 开头是注释/心跳，忽略
      continue
    }
    const colon = line.indexOf(":")
    const field = colon < 0
      ? line
      : line.slice(0, colon)
    // 规范：冒号后若紧跟一个空格则跳过它；没有空格时取剩余全部
    let value = colon < 0
      ? ""
      : line.slice(colon + 1)
    if (value.startsWith(" ")) {
      value = value.slice(1)
    }
    switch (field) {
      case "id":
        id = value
        break
      case "event":
        event = value
        break
      case "data":
        dataLines.push(value)
        break
      default:
        // 未知字段按规范忽略（服务端将来扩展也不至于炸掉整条流）
        break
    }
  }

  if (dataLines.length === 0 && event === "" && id === "") {
    return null // 纯心跳 / 空帧
  }
  return {
    id,
    event,
    data: dataLines.join("\n")
  }
}

export interface NotificationPayload {
  readonly id: string
  readonly messageId: string
  readonly recipientUserId: string
  readonly title: string
  readonly content: string
  readonly status: string
  /** epoch 毫秒；null = 载荷里没给或不可解析（不用 0 冒充 1970 年） */
  readonly createdAt: number | null
}

/**
 * SSE 载荷的时间戳 → epoch 毫秒。
 *
 * **后端给的是 Unix 秒数字**（biz.publish 里 `r.CreatedAt.Unix()`），2026-12-15
 * 真起带 SSE 的后端实测：`"created_at":1797313058`。旧实现用「只认字符串」的取值
 * 函数处理它，于是推送来的消息时间**静默变成空串**——不报错、不丢消息，只是时间没了。
 *
 * 这里三种形状都认，归一成毫秒：
 *   - number：Unix 秒（实测形状）
 *   - 纯数字字符串：同按秒处理（防后端哪天改成字符串化的秒）
 *   - ISO 字符串：按 RFC 3339 解析
 * 解析不出来返回 null，不用 0 冒充纪元起点。
 */
function toEpochMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value * 1000
  }
  if (typeof value === "string" && value !== "") {
    const asNumber = Number(value)
    if (Number.isFinite(asNumber) && /^[\d.]+$/.test(value.trim())) {
      return asNumber * 1000
    }
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) {
      return parsed
    }
  }
  return null
}

/**
 * 把 `event: notification` 的 data 转成领域对象。
 *
 * 后端载荷是 `map[string]any` 直出（见 biz 的 publish），字段是 snake_case；
 * 形状不符时返回 null——**不抛**：一条坏帧不该把整条推送流拆掉，页面仍可从
 * 收件箱拉取补齐。
 */
export function parseNotification(frame: SseFrame): NotificationPayload | null {
  if (frame.event !== "notification" || frame.data === "") {
    return null
  }
  let raw: unknown
  try {
    raw = JSON.parse(frame.data)
  } catch {
    return null
  }
  if (typeof raw !== "object" || raw === null) {
    return null
  }
  const o = raw as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === "string"
    ? v
    : "")
  const id = str(o.id)
  const title = str(o.title)
  if (id === "" || title === "") {
    return null
  }
  return {
    id,
    messageId: str(o.message_id),
    recipientUserId: str(o.recipient_user_id),
    title,
    content: str(o.content),
    status: str(o.status),
    createdAt: toEpochMs(o.created_at)
  }
}
