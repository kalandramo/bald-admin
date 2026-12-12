import type { CurrentUser } from "@/shared/api/domain"
import { create } from "zustand"
import { api } from "@/shared/api/client"
import { ApiFailure } from "@/shared/api/http"

const TOKEN_KEY = "bald-admin-react.token"

/** 隐私模式等场景下 localStorage 可能抛错，会话退化为内存态而不是整页崩溃 */
function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token === null) {
      window.localStorage.removeItem(TOKEN_KEY)
    } else {
      window.localStorage.setItem(TOKEN_KEY, token)
    }
  } catch {
    // 存储不可用时只保留内存态
  }
}

export interface SessionState {
  readonly token: string | null
  readonly user: CurrentUser | null
  signIn: (token: string, user: CurrentUser) => void
  /** 刷新页面后用已存 token 补取用户信息；失败视为会话失效 */
  restoreUser: () => Promise<void>
  signOut: () => void
}

export const useSession = create<SessionState>()((set, get) => ({
  token: readStoredToken(),
  user: null,
  signIn: (token, user) => {
    writeStoredToken(token)
    set({ token, user })
  },
  restoreUser: async () => {
    try {
      const user = await api.whoAmI()
      set({ user })
    } catch {
      get().signOut()
    }
  },
  signOut: () => {
    writeStoredToken(null)
    set({ token: null, user: null })
  }
}))

/** 登录失败：message 直接给人看，reason 是后端的稳定标识（决策：程序化出口） */
export class LoginFailure extends Error {
  readonly reason: string | null

  constructor(message: string, reason: string | null) {
    super(message)
    this.name = "LoginFailure"
    this.reason = reason
  }
}

/**
 * 登录 = 换 token + 用 token 取当前用户，两步都成功才写入会话。
 * 任一步失败都不留下半截会话。
 */
export async function loginWithPassword(username: string, password: string): Promise<CurrentUser> {
  try {
    const pair = await api.login({ username, password })
    const user = await api.whoAmI(pair.accessToken)
    useSession.getState().signIn(pair.accessToken, user)
    return user
  } catch (error) {
    useSession.getState().signOut()
    if (error instanceof ApiFailure && error.detail.kind === "http") {
      throw new LoginFailure(error.detail.message, error.detail.reason)
    }
    if (error instanceof ApiFailure) {
      throw new LoginFailure(error.detail.message, null)
    }
    throw new LoginFailure("登录失败", null)
  }
}
