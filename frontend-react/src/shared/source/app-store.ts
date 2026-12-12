import { create } from "zustand"

/**
 * 数据源：live 读真实后端，demo 读本地演示数据。
 * 与会话相互独立——没有 token 时选 live 会被路由守卫送去登录。
 */
export type DataSource = "live" | "demo"

const SOURCE_KEY = "bald-admin-react.source"

function readStoredSource(): DataSource {
  try {
    return window.localStorage.getItem(SOURCE_KEY) === "demo"
      ? "demo"
      : "live"
  } catch {
    return "live"
  }
}

function writeStoredSource(source: DataSource): void {
  try {
    window.localStorage.setItem(SOURCE_KEY, source)
  } catch {
    // 存储不可用时只保留内存态
  }
}

export interface AppState {
  readonly source: DataSource
  enterDemo: () => void
  goLive: () => void
}

export const useAppStore = create<AppState>()(set => ({
  source: readStoredSource(),
  enterDemo: () => {
    writeStoredSource("demo")
    set({ source: "demo" })
  },
  goLive: () => {
    writeStoredSource("live")
    set({ source: "live" })
  }
}))
