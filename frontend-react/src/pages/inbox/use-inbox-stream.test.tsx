import type { ReactNode } from "react"
import type { InboxItem } from "@/shared/api/domain"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useSession } from "@/shared/auth/session"
import { INBOX_KEY } from "./use-inbox"
import { useInboxStream } from "./use-inbox-stream"

/**
 * 推送**并入缓存**的判据。
 *
 * 为什么单独钉这一条：`useInbox` 的 queryKey 是 `[...INBOX_KEY, source]`，而并入若用
 * 精确 key（`INBOX_KEY` = `["inbox"]`）就**永不命中**——推送收到、回调跑了、界面上
 * 什么都没有，是最难查的一种失效（没有报错、没有网络失败，只是数据不动）。
 * 这里 mock 掉传输层，直接驱动 onNotification，断言缓存真的变了。
 */
const captured: { onNotification?: (payload: unknown) => void } = {}

vi.mock("@/shared/events/notification-stream", () => ({
  startNotificationStream: (options: { onNotification: (payload: unknown) => void }) => {
    captured.onNotification = options.onNotification
    return () => undefined
  }
}))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false }
  }
})

function wrapper({ children }: { children: ReactNode }): ReactNode {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

/** 后端 SSE 载荷的真实形状：created_at 是 **Unix 秒数字**（不是 ISO 字符串）。 */
const payload = {
  id: "t-default:msg:m9:u-admin",
  messageId: "t-default:msg:m9",
  recipientUserId: "u-admin",
  title: "推送进来的新信",
  content: "正文",
  status: "UNREAD",
  createdAt: 1797313058000
}

beforeEach(() => {
  queryClient.clear()
})

describe("useInboxStream", () => {
  it("未登录（无 token）时不订阅", async () => {
    const { result } = renderHook(() => useInboxStream(true), { wrapper })
    await waitFor(() => expect(result.current.state).toBe("closed"))
    expect(captured.onNotification).toBeUndefined()
  })

  it("演示模式（enabled=false）不订阅", async () => {
    const { result } = renderHook(() => useInboxStream(false), { wrapper })
    await waitFor(() => expect(result.current.state).toBe("closed"))
  })
})

describe("推送并入收件箱缓存", () => {
  it("收到的通知按 [inbox, source] 前缀命中，并排在最前", async () => {
    // 会话就绪是订阅的第三道门槛：stream 必须等于 token 主体（后端实测 403）
    useSession.getState().signIn("fake.jwt.token", {
      username: "admin",
      userId: "u-admin",
      tenantId: "t-default",
      roles: ["admin"]
    })
    // 预置一份 live 源的缓存（key 带 source，与 useInbox 一致）
    const seed: readonly InboxItem[] = [
      {
        id: "old",
        messageId: "m-old",
        senderUserId: "u-x",
        title: "旧信",
        content: "旧正文",
        state: "read",
        readAt: null,
        createdAt: 1700000000000
      }
    ]
    queryClient.setQueryData([...INBOX_KEY, "live"], seed)

    renderHook(() => useInboxStream(true), { wrapper })
    await waitFor(() => expect(captured.onNotification).toBeDefined())

    captured.onNotification?.(payload)

    const after = queryClient.getQueryData<readonly InboxItem[]>([...INBOX_KEY, "live"])
    expect(after?.map(item => item.id)).toEqual([payload.id, "old"])
    // 时间戳来自 Unix 秒数字，必须已归一成毫秒（否则排序会把它排在最后）
    expect(after?.[0]?.createdAt).toBe(1797313058000)
    expect(after?.[0]?.state).toBe("unread")

    useSession.getState().signOut()
  })

  it("同一条重复推送不产生第二行（幂等并入）", async () => {
    useSession.getState().signIn("fake.jwt.token", {
      username: "admin",
      userId: "u-admin",
      tenantId: "t-default",
      roles: ["admin"]
    })
    queryClient.setQueryData([...INBOX_KEY, "live"], [])
    renderHook(() => useInboxStream(true), { wrapper })
    await waitFor(() => expect(captured.onNotification).toBeDefined())

    captured.onNotification?.(payload)
    captured.onNotification?.(payload)

    const after = queryClient.getQueryData<readonly InboxItem[]>([...INBOX_KEY, "live"])
    expect(after).toHaveLength(1)
    useSession.getState().signOut()
  })
})
