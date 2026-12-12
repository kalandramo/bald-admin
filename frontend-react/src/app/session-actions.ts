import { api } from "@/shared/api/client"
import { useSession } from "@/shared/auth/session"

/**
 * 退出登录：先让后端吊销 token（需要请求里带着它），再清本地会话。
 * 远端吊销失败（网络不通、已过期）不阻断本地登出。
 */
export async function logout(): Promise<void> {
  if (useSession.getState().token !== null) {
    try {
      await api.logout()
    } catch {
      // 本地登出照常进行
    }
  }
  useSession.getState().signOut()
}
