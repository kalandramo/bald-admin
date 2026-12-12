import { useSession } from "@/shared/auth/session"
import { createApi } from "./endpoints"
import { createHttpClient } from "./http"

/** 全局唯一的接口客户端；token 从会话里现取，登出后立刻失效 */
export const api = createApi(createHttpClient(() => useSession.getState().token))
