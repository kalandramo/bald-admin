import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query"
import { ApiFailure, isUnauthorized } from "@/shared/api/http"
import { useSession } from "@/shared/auth/session"

/**
 * 重试策略：网络抖动最多再试两次；5xx 与契约不符只再试一次；
 * 其余 4xx 是确定性结果（无权限、参数错），重试没有意义。
 */
export function shouldRetry(failureCount: number, error: Error): boolean {
  if (!(error instanceof ApiFailure) || error.detail.kind === "network") {
    return failureCount < 2
  }
  const status = error.detail.kind === "http"
    ? error.detail.status
    : 0
  return failureCount < 1 && (error.detail.kind === "contract" || status >= 500)
}

function expireOnUnauthorized(error: Error): void {
  if (isUnauthorized(error)) {
    // 只清 token；回登录页由 Shell 对 token 的订阅 effect 触发（app/shell.tsx）
    useSession.getState().signOut()
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: expireOnUnauthorized }),
  mutationCache: new MutationCache({ onError: expireOnUnauthorized }),
  defaultOptions: {
    queries: {
      retry: shouldRetry,
      staleTime: 2000,
      // 页面切到后台时轮询自动暂停，回来立刻补一次
      refetchOnWindowFocus: true,
      refetchOnReconnect: true
    }
  }
})
