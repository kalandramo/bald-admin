import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router"
import { Maximize, Minimize } from "lucide-react"
import { useEffect, useState } from "react"
import { logout } from "@/app/session-actions"
import { useSession } from "@/shared/auth/session"
import { useNow } from "@/shared/hooks/use-now"
import { formatClockDate, formatTime } from "@/shared/lib/format"
import { useAppStore } from "@/shared/source/app-store"
import { BrandMark } from "@/shared/ui/brand"
import { Segmented } from "@/shared/ui/segmented"

function useFullscreen(): [boolean, () => void] {
  const [active, setActive] = useState(() => document.fullscreenElement !== null)

  useEffect(() => {
    const sync = (): void => setActive(document.fullscreenElement !== null)
    document.addEventListener("fullscreenchange", sync)
    return () => {
      document.removeEventListener("fullscreenchange", sync)
    }
  }, [])

  const toggle = (): void => {
    if (document.fullscreenElement === null) {
      void document.documentElement.requestFullscreen().catch(() => undefined)
    } else {
      void document.exitFullscreen().catch(() => undefined)
    }
  }

  return [active, toggle]
}

/** 应用外壳：顶栏（导航、时钟、数据源、账号）+ 页面 + 状态栏 */
export function Shell() {
  const now = useNow()
  const source = useAppStore(state => state.source)
  const goLive = useAppStore(state => state.goLive)
  const enterDemo = useAppStore(state => state.enterDemo)
  const token = useSession(state => state.token)
  const user = useSession(state => state.user)
  const restoreUser = useSession(state => state.restoreUser)
  const navigate = useNavigate()
  const location = useLocation()
  const [fullscreen, toggleFullscreen] = useFullscreen()

  // 会话失效（401 → signOut）后不停留在错误态：立刻回登录页并带上去处
  useEffect(() => {
    if (token === null && source === "live") {
      void navigate({
        to: "/login",
        search: { redirect: location.href }
      })
    }
  }, [token, source, location.href, navigate])

  // 刷新后 token 还在但内存里没有用户信息：补拉一次 whoAmI
  useEffect(() => {
    if (token !== null && user === null) {
      void restoreUser()
    }
  }, [token, user, restoreUser])

  async function onSignOut(): Promise<void> {
    await logout()
    await navigate({ to: "/login" })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <a href="#shell-main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-amber focus:px-3 focus:py-2 focus:text-sm focus:text-ground">
        跳到主内容
      </a>
      <header className="flex h-14 flex-none items-center gap-3 overflow-x-auto border-b border-line px-4 sm:gap-6 sm:px-5">
        <Link to="/" className="flex flex-none items-center gap-2.5 whitespace-nowrap font-display text-base font-semibold tracking-wide text-ink">
          <BrandMark />
          <span className="hidden sm:inline">bald-admin</span>
        </Link>

        <nav aria-label="主导航" className="flex flex-none items-center gap-1">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            指挥台
          </Link>
          <Link
            to="/audit"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            审计
          </Link>
          <Link
            to="/users"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            用户
          </Link>
          <Link
            to="/menus"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            菜单
          </Link>
          <Link
            to="/dicts"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            字典
          </Link>
          <Link
            to="/tasks"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            任务
          </Link>
          <Link
            to="/org-units"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            组织
          </Link>
          <Link
            to="/positions"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            职位
          </Link>
          <Link
            to="/tenants"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            租户
          </Link>
          <Link
            to="/inbox"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            收件箱
          </Link>
          <Link
            to="/secrets"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            机密
          </Link>
          <Link
            to="/languages"
            className="whitespace-nowrap px-3 py-1.5 text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
            activeProps={{ "className": "bg-raised text-ink", "aria-current": "page" }}
          >
            语言
          </Link>
        </nav>

        <div className="ml-auto flex flex-none items-center gap-3 sm:gap-4">
          <time dateTime={new Date(now).toISOString()} className="num hidden text-sm text-ink-2 lg:block">
            {formatClockDate(now)}
            {" "}
            {formatTime(now)}
          </time>

          <Segmented
            label="数据源"
            value={source}
            onChange={(next) => {
              if (next === "demo") {
                enterDemo()
              } else {
                goLive()
              }
            }}
            options={[
              { value: "live", label: "实时" },
              { value: "demo", label: "演示" }
            ]}
          />

          {user === null
            ? (
                <Link to="/login" className="text-sm text-ink-2 hover:text-ink">登录</Link>
              )
            : (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-ink">
                    {user.username}
                    <span className="ml-2 text-xs text-ink-3">{user.roles.join(" · ")}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:text-ink"
                  >
                    退出
                  </button>
                </div>
              )}

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? "退出全屏" : "进入全屏"}
            className="flex size-8 items-center justify-center text-ink-2 transition-colors duration-200 ease-out-quart hover:bg-raised hover:text-ink"
          >
            {fullscreen
              ? <Minimize className="size-4" aria-hidden="true" />
              : <Maximize className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main id="shell-main" tabIndex={-1} className="min-h-0 flex-1 outline-none">
        <Outlet />
      </main>

      <StatusBar />
    </div>
  )
}

function StatusBar() {
  const source = useAppStore(state => state.source)
  return (
    <footer className="flex h-8 flex-none items-center justify-between gap-4 border-t border-line px-5 text-xs text-ink-3">
      <span>
        数据源 ·
        {source === "demo"
          ? " 演示数据（非真实后端）"
          : " 实时"}
      </span>
      <span className="num">v0.1.0</span>
    </footer>
  )
}
