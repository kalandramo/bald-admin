import type { InboxItem } from "@/shared/api/domain"
import type { StreamState } from "@/shared/events/notification-stream"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { toInboxState } from "@/shared/api/mapping"
import { useSession } from "@/shared/auth/session"
import { startNotificationStream } from "@/shared/events/notification-stream"
import { INBOX_KEY } from "./use-inbox"

/**
 * 收件箱的实时推送接线（把已有的 SSE 地基接到收件箱缓存上）。
 *
 * 三条必要条件是**实测**出来的，缺一条就不该连：
 *  1. live 模式 —— 演示模式没有后端可连，连了只会一直 closed；
 *  2. 有 token —— 后端授权钩子要求 `Authorization` 头，无 token 直接 401；
 *  3. **已知自己的 userId** —— stream 必须等于 token 主体，不一致后端返 403
 *     （实测 admin 的 token 订 `u-alice` 的流就是 403，这是防越权窃听）。
 *     刷新页面时 token 已在本地但 `session.user` 还没补回来，此时**不能**用猜测的
 *     stream 去连，必须等 whoami 落定。
 *
 * 收到的载荷转成 InboxItem 后**并入缓存**（按 id 去重、新的在前），不等重新拉取——
 * 收件箱的体验要点就是「新信立刻出现」。后端 `ListUserInbox` 不保证顺序，前端排序
 * 已在 `toInboxList` 定死，这里保持同一规则。
 */
export interface InboxStreamHandle {
  readonly state: StreamState
  /** 本次会话内经推送进来的条数（指示灯旁的自证数字，不是未读总数） */
  readonly pushed: number
}

/** SSE 基址：显式配置优先，否则同源（开发期由 vite 代理 /events 到 SSE 端口）。 */
function sseBaseUrl(): string {
  const configured = (import.meta.env.VITE_SSE_BASE_URL as string | undefined) ?? ""
  return configured === ""
    ? window.location.origin
    : configured.replace(/\/$/, "")
}

export function useInboxStream(enabled: boolean): InboxStreamHandle {
  const queryClient = useQueryClient()
  const token = useSession(state => state.token)
  const userId = useSession(state => state.user?.userId ?? "")
  const [state, setState] = useState<StreamState>("closed")
  const [pushed, setPushed] = useState(0)

  useEffect(() => {
    // 条件不满足时直接不订阅：上一次订阅的 cleanup 已经调过 stop()（内部会置
    // closed），这里再 setState 一次属于 effect 内同步 setState，既多余又会触发
    // react-hooks 警告。初值本身就是 closed。
    if (!enabled || token === null || userId === "") {
      return
    }
    const stop = startNotificationStream({
      baseUrl: sseBaseUrl(),
      streamId: userId,
      token,
      onState: setState,
      onNotification: (payload) => {
        // 载荷字段名与 REST 的 Recipient 一致（snake_case），复用同一个转换器；
        // 时间戳差异（这里是 Unix 秒数字，REST 是 RFC3339 字符串）已由
        // parseNotification 归一成 epoch 毫秒。
        // 手工构造而**不复用 toInboxItem**：两者输入不同型——REST 的 Recipient 带
        // `sender_user_id` 且时间是 ISO 字符串，SSE 载荷**没有发送者**、时间已由
        // parseNotification 归一成 epoch 毫秒。硬套会丢时间戳，于是这条新信被排到
        // 列表**末尾**（收件箱按时间倒序），看起来像「推送到了但没出现」。
        const item: InboxItem = {
          id: payload.id,
          messageId: payload.messageId,
          // SSE 载荷不含 sender_user_id：留空而不是猜，页面据此不显示「来自」
          senderUserId: "",
          title: payload.title,
          content: payload.content,
          state: toInboxState(payload.status),
          readAt: null,
          createdAt: payload.createdAt
        }
        // 按前缀匹配所有源的收件箱缓存（key 形如 ["inbox", source]）：用精确 key
        // 会静默不命中，推送看起来「收到了但界面没变」是最难查的失效形态。
        queryClient.setQueriesData<readonly InboxItem[]>(
          { queryKey: INBOX_KEY },
          (previous = []) => {
            if (previous.some(existing => existing.id === item.id)) {
              return previous
            }
            return [item, ...previous].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
          }
        )
        setPushed(count => count + 1)
      }
    })
    return () => {
      stop()
    }
  }, [enabled, token, userId, queryClient])

  return { state, pushed }
}
