import type { InboxItem } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  inboxServiceDeleteFromInbox,
  inboxServiceListUserInbox,
  inboxServiceMarkAsRead,
  inboxServiceMarkStatus
} from "@/api/generated/hooks/inbox-service"
import {
  InboxServiceDeleteFromInboxResponse,
  InboxServiceMarkAsReadResponse,
  InboxServiceMarkStatusResponse
} from "@/api/generated/zod/inbox-service.zod"
import { toInboxList } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 收件箱的数据层。
 *
 * 契约事实（都经实测）：
 *  - `GET /v1/inbox` **无查询参数**，返回当前用户的全部收件记录（软删的已被后端
 *    过滤掉），不保证顺序——所以排序在前端（`toInboxList` 按时间倒序）。
 *  - `POST /v1/inbox/mark-status` 的 status **只接受 UNREAD / READ**（2026-12-15
 *    修的白名单）。传别的会 400，页面因此只用这两个值。
 *  - 四个入口都按当前用户过滤，越权 404——所以页面不需要自己做权限判断，
 *    也不需要区分「不存在」与「不是你的」。
 *
 * 演示模式：只读（写操作从入口就禁用），不订阅推送。
 */
export const INBOX_KEY = ["inbox"] as const

export function useInbox() {
  const source = useAppStore(state => state.source)
  return useQuery({
    // key 必须带上 source：queryFn 读的是这个值，而 TanStack 只在 key 变化时重取。
    // 不带就会在「演示 ↔ 实时」切换后继续显示上一个数据源的收件箱（同族页面
    // 都用 [...KEY, source] 正是为此）。
    queryKey: [...INBOX_KEY, source],
    retry: false,
    queryFn: async (): Promise<readonly InboxItem[]> => {
      if (source === "demo") {
        return toInboxList(getDemoWorld().inbox())
      }
      const wire = await inboxServiceListUserInbox()
      return toInboxList(wire)
    }
  })
}

/** 标记单条已读（后端幂等：已读再标不会改 read_at） */
export function useMarkRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const wire = await inboxServiceMarkAsRead({ id })
      InboxServiceMarkAsReadResponse.parse(wire)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
    }
  })
}

/** 全部标为已读：只挑当前未读的 id，一次 mark-status 提交 */
export function useMarkAllRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (ids: readonly string[]): Promise<void> => {
      if (ids.length === 0) {
        return
      }
      const wire = await inboxServiceMarkStatus({
        ids: [...ids],
        status: "READ"
      })
      InboxServiceMarkStatusResponse.parse(wire)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
    }
  })
}

/** 从收件箱移除（后端是软删 DELETED，保留投递审计痕迹） */
export function useRemoveFromInbox() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const wire = await inboxServiceDeleteFromInbox({ id })
      InboxServiceDeleteFromInboxResponse.parse(wire)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
    }
  })
}

/** 当前未读条数（用于导航徽标与「全部已读」按钮的可用性） */
export function countUnread(items: readonly InboxItem[]): number {
  return items.filter(item => item.state === "unread").length
}
