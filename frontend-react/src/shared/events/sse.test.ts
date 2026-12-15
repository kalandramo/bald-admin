import { describe, expect, it } from "vitest"
import { parseNotification, parseSseChunk } from "./sse"

/**
 * SSE 帧解析判据。用**后端真实吐出的字节形状**做样本（2026-12-15 实测抓的）：
 *
 *   id:
 *   data: {"content":"...","created_at":1797304731,"id":"...","status":"UNREAD"}
 *   event: notification
 *   <空行>
 *
 * 注意 `id:` 后面是空的、`data` 在 `event` **之前**——按行顺序读字段、遇空行收帧，
 * 不能假设字段顺序。
 */
const REAL_FRAME = `id:
data: {"content":"这条应该被 SSE 推到 alice","created_at":1797304731,"id":"t-default:msg:5d9c:u-alice","message_id":"t-default:msg:5d9c","recipient_user_id":"u-alice","status":"UNREAD","title":"实时推送测试"}
event: notification

`

describe("parseSseChunk", () => {
  it("解析后端真实帧（id 为空、data 在 event 之前）", () => {
    const { frames, rest } = parseSseChunk(REAL_FRAME)
    expect(rest).toBe("")
    expect(frames).toHaveLength(1)
    const only = frames[0]
    expect(only).toBeDefined()
    expect(only?.event).toBe("notification")
    expect(only?.id).toBe("")
    expect(JSON.parse(only?.data ?? "{}").title).toBe("实时推送测试")
  })

  it("不完整的帧留在 rest 里，补齐后才出帧（流式分片不会丢）", () => {
    const half = REAL_FRAME.slice(0, 40)
    const first = parseSseChunk(half)
    expect(first.frames).toHaveLength(0)
    expect(first.rest).toBe(half)

    const second = parseSseChunk(first.rest + REAL_FRAME.slice(40))
    expect(second.frames).toHaveLength(1)
    expect(second.rest).toBe("")
  })

  it("一次到达多帧时全部按序解析", () => {
    const two = REAL_FRAME + REAL_FRAME
    const { frames } = parseSseChunk(two)
    expect(frames).toHaveLength(2)
  })

  it("心跳注释与空帧被跳过，不当成通知", () => {
    const withComment = `: keep-alive\n\n${REAL_FRAME}`
    const { frames } = parseSseChunk(withComment)
    expect(frames).toHaveLength(1)
    const only = frames[0]
    expect(only).toBeDefined()
    expect(only === undefined
      ? null
      : parseNotification(only)).not.toBeNull()
  })

  it("cRLF 换行同样识别（网关可能改写行尾）", () => {
    const crlf = REAL_FRAME.replace(/\n/g, "\r\n")
    const { frames } = parseSseChunk(crlf)
    expect(frames).toHaveLength(1)
    expect(frames[0]?.event).toBe("notification")
  })
})

describe("parseNotification", () => {
  const frame = (event: string, data: string) => ({ id: "", event, data })

  it("snake_case 字段映射到领域形状", () => {
    const payload = parseNotification(frame(
      "notification",
      JSON.stringify({
        id: "r1",
        message_id: "m1",
        recipient_user_id: "u-alice",
        title: "标题",
        content: "正文",
        status: "UNREAD",
        // 真实形状：biz.publish 发的是 `CreatedAt.Unix()`，即 **数字秒**
        created_at: 1797304731
      })
    ))
    expect(payload).not.toBeNull()
    expect(payload?.messageId).toBe("m1")
    expect(payload?.recipientUserId).toBe("u-alice")
    expect(payload?.content).toBe("正文")
    // 数字秒必须归一成 epoch 毫秒——旧实现走「只认字符串」的取值，这里会得空串
    expect(payload?.createdAt).toBe(1797304731000)
  })

  it("created_at 的三种形状都归一到毫秒，坏值给 null 而不是 0", () => {
    // 注意不要用 `?? "missing"` 兜底：createdAt 合法返回 null 时也会落进兜底分支，
    // 于是「null 的断言」永远测不到 null。这里显式区分「整帧被拒」与「时间为 null」。
    const of = (created: unknown): number | null => {
      const payload = parseNotification(frame(
        "notification",
        JSON.stringify({ id: "r1", title: "t", created_at: created })
      ))
      if (payload === null) {
        throw new Error("帧被意外拒绝")
      }
      return payload.createdAt
    }

    expect(of(1797304731)).toBe(1797304731000) // 实测形状：数字秒
    expect(of("1797304731")).toBe(1797304731000) // 字符串化的秒
    expect(of("2026-12-15T05:37:38Z")).toBe(Date.parse("2026-12-15T05:37:38Z")) // ISO
    expect(of(null)).toBeNull() // 没给就是没给，不用 1970 年冒充
    expect(of("not a time")).toBeNull()
  })

  it("事件名不是 notification 时忽略（未来扩展不影响本流）", () => {
    expect(parseNotification(frame("something_else", `{"id":"r1","title":"t"}`))).toBeNull()
  })

  it("坏 JSON / 缺 id / 缺 title 返回 null 而不是抛——一条坏帧不拆整条流", () => {
    expect(parseNotification(frame("notification", "{"))).toBeNull()
    expect(parseNotification(frame("notification", `{"title":"t"}`))).toBeNull()
    expect(parseNotification(frame("notification", `{"id":"r1"}`))).toBeNull()
    expect(parseNotification(frame("notification", `"just a string"`))).toBeNull()
  })
})
