import type { FormEvent } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"
import { useId, useState } from "react"
import { safeRedirect } from "@/shared/auth/redirect"
import { loginWithPassword } from "@/shared/auth/session"
import { useAppStore } from "@/shared/source/app-store"
import { BrandMark } from "@/shared/ui/brand"
import { Button } from "@/shared/ui/button"
import { TextField } from "@/shared/ui/text-field"
import { OrbitField } from "./orbit-field"

export function LoginPage() {
  const navigate = useNavigate()
  const search = useSearch({ from: "/login" })
  const enterDemo = useAppStore(state => state.enterDemo)
  const goLive = useAppStore(state => state.goLive)
  const hintId = useId()

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (pending) {
      return
    }
    const name = username.trim()
    if (name === "" || password === "") {
      setError("请输入用户名和密码")
      return
    }

    setPending(true)
    setError(null)
    try {
      await loginWithPassword(name, password)
      goLive()
      await navigate({ href: safeRedirect(search.redirect) ?? "/" })
    } catch (caught) {
      setError(caught instanceof Error
        ? caught.message
        : "登录失败")
      setPassword("")
    } finally {
      setPending(false)
    }
  }

  function onPreview(): void {
    enterDemo()
    void navigate({ to: "/" })
  }

  return (
    <main className="grid min-h-full lg:grid-cols-[1.3fr_1fr]">
      <section className="relative hidden overflow-hidden border-r border-line lg:block" aria-label="关于 bald-admin">
        <OrbitField />
        <div className="absolute inset-0 flex flex-col justify-between p-10">
          <div className="flex items-center gap-3 font-display text-lg font-semibold tracking-wide text-ink">
            <BrandMark />
            bald-admin
          </div>
          <div className="enter">
            <p className="whitespace-nowrap font-display text-2xl font-semibold leading-tight text-ink">
              用户、权限、租户与审计的管理控制台
            </p>
            <p className="num mt-4 text-xs text-ink-3">JWT 认证 · RBAC 授权 · 审计留痕</p>
          </div>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <form onSubmit={onSubmit} aria-describedby={hintId} className="enter w-full max-w-sm">
          <h1 className="font-display text-xl font-semibold text-ink">登录</h1>
          <p id={hintId} className="mt-2 text-sm text-ink-2">使用管理员分配的账号进入控制台</p>

          <div className="mt-8 flex flex-col gap-5">
            <TextField
              label="用户名"
              value={username}
              onChange={setUsername}
              autoComplete="username"
              autoFocus
            />
            <TextField
              label="密码"
              value={password}
              onChange={setPassword}
              type="password"
              autoComplete="current-password"
            />
          </div>

          {error !== null && (
            <p role="alert" className="mt-4 text-sm text-alert">{error}</p>
          )}

          <Button type="submit" disabled={pending} className="mt-6 w-full">
            {pending ? "正在登录" : "登录"}
          </Button>

          {import.meta.env.DEV && (
            <p className="mt-3 text-xs text-ink-3">本地种子账号：admin / admin123</p>
          )}

          <div className="mt-8 border-t border-line pt-5">
            <button
              type="button"
              onClick={onPreview}
              className="group flex w-full items-center justify-between gap-4 text-left text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:text-ink"
            >
              <span>不连接后端，用演示数据看看大盘</span>
              <ArrowRight
                className="size-4 flex-none transition-transform duration-200 ease-out-quart group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
