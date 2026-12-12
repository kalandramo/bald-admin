import type { AuditPage } from "@/shared/api/domain"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/shared/api/client"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "./app-store"

/** 大盘各面板的刷新节奏 */
const REFRESH_MS = 6000

export function useSource() {
  return useAppStore(state => state.source)
}

export function useOverview() {
  const source = useSource()
  return useQuery({
    queryKey: ["dash", "overview", source],
    queryFn: () => (source === "demo"
      ? getDemoWorld().overview()
      : api.overview()),
    refetchInterval: REFRESH_MS
  })
}

export function useLoginTrend(days: number) {
  const source = useSource()
  return useQuery({
    queryKey: ["dash", "trend", source, days],
    queryFn: () => (source === "demo"
      ? getDemoWorld().loginTrend(days)
      : api.loginTrend(days)),
    refetchInterval: REFRESH_MS
  })
}

export function useOperationActions() {
  const source = useSource()
  return useQuery({
    queryKey: ["dash", "actions", source],
    queryFn: () => (source === "demo"
      ? getDemoWorld().operationActions()
      : api.operationActions()),
    refetchInterval: REFRESH_MS
  })
}

export function useLoginStatus() {
  const source = useSource()
  return useQuery({
    queryKey: ["dash", "status", source],
    queryFn: () => (source === "demo"
      ? getDemoWorld().loginStatus()
      : api.loginStatus()),
    refetchInterval: REFRESH_MS
  })
}

/** 事件流的最近一页，供并入 feed  store；paused 时停止轮询 */
export function useRecentAudit(limit: number, enabled: boolean) {
  const source = useSource()
  return useQuery<AuditPage>({
    queryKey: ["audit", "recent", source, limit],
    queryFn: () => (source === "demo"
      ? {
          events: getDemoWorld().recentEvents(limit),
          nextToken: null,
          total: null
        }
      : api.auditEvents({ pageSize: limit })),
    refetchInterval: REFRESH_MS,
    enabled
  })
}
