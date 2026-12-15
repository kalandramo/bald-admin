import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { maskSecret } from "@/shared/api/mapping"
import { useAppStore } from "@/shared/source/app-store"
import { DeleteDialog, SecretsPage } from "./secrets-page"

/**
 * 机密页判据（演示数据源）。这一页是**唯一没有列表**的页，判据盯的是「敏感值怎么
 * 露面」和「文案有没有说实话」：
 *
 *   1. 默认遮罩，明文不出现在 DOM 里（不是视觉上藏起来，而是根本不渲染）；
 *   2. 点「显示」才出明文，再点收回；
 *   3. **换一条机密时自动收回**——不把上一把钥匙留在屏幕上；
 *   4. 不存在的 ID 文案是「不存在，或不属于当前租户」，不能说「无权限」（跨租户
 *      与不存在同码 404，是后端刻意不透露别租户有无该条）；
 *   5. 演示模式下删除入口从入口就不可用。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <SecretsPage />
    </QueryClientProvider>
  )
}

function query(id: string): void {
  fireEvent.change(screen.getByLabelText("机密 ID"), {
    target: { value: id }
  })
  fireEvent.click(screen.getByRole("button", { name: /查询/ }))
}

describe("机密页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("未输入 ID 时说明为什么没有列表，而不是显示空表", () => {
    renderPage()
    expect(screen.getByText(/机密是受限资源/)).toBeInTheDocument()
    expect(screen.queryByRole("table")).toBeNull()
  })

  it("默认遮罩：明文不出现在 DOM 里，只有遮罩串", async () => {
    renderPage()
    query("s-db-pwd")

    expect(await screen.findByText("数据库口令")).toBeInTheDocument()
    // 遮罩串在，明文不在——这是「默认不泄露」的硬判据
    expect(screen.getByText(maskSecret("demo-db-pwd-1a2b3c"))).toBeInTheDocument()
    expect(screen.queryByText("demo-db-pwd-1a2b3c")).toBeNull()
  })

  it("点显示才出明文，再点收回", async () => {
    renderPage()
    query("s-db-pwd")
    await screen.findByText("数据库口令")

    fireEvent.click(screen.getByRole("button", { name: /显示/ }))
    expect(screen.getByText("demo-db-pwd-1a2b3c")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /隐藏/ }))
    expect(screen.queryByText("demo-db-pwd-1a2b3c")).toBeNull()
  })

  it("换一条机密自动收回显示（不把上一把钥匙留在屏幕上）", async () => {
    renderPage()
    query("s-db-pwd")
    await screen.findByText("数据库口令")
    fireEvent.click(screen.getByRole("button", { name: /显示/ }))
    expect(screen.getByText("demo-db-pwd-1a2b3c")).toBeInTheDocument()

    query("s-api-key")
    await screen.findByText("开放平台密钥")

    // 新条目默认仍是遮罩态：明文与「隐藏」按钮都不该在
    expect(screen.queryByText("demo-ak-9f8e7d")).toBeNull()
    expect(screen.queryByRole("button", { name: /隐藏/ })).toBeNull()
    expect(screen.getByRole("button", { name: /显示/ })).toBeInTheDocument()
  })

  it("不存在的 ID：文案说「不存在或不属于当前租户」，不说「无权限」", async () => {
    renderPage()
    query("s-nope")

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(/不存在该机密/)
    expect(alert).toHaveTextContent(/不属于当前租户/)
    // 404 与 403 语义不同：这里是 404，不能渲染成权限问题
    expect(alert).not.toHaveTextContent(/无权限/)
  })

  it("viewer 与归属租户如实展示（审计语义）", async () => {
    renderPage()
    query("s-db-pwd")
    await screen.findByText("数据库口令")

    expect(screen.getByText("t-default")).toBeInTheDocument()
    expect(screen.getByText("admin")).toBeInTheDocument()
    expect(screen.getByText(/后端回填的审计语义/)).toBeInTheDocument()
  })

  it("演示模式下删除入口从入口就不可用", async () => {
    renderPage()
    query("s-db-pwd")
    await screen.findByText("数据库口令")

    const remove = screen.getByRole("button", { name: /删除机密/ })
    expect(remove).toBeDisabled()
    expect(remove).toHaveClass("text-ink-2")
  })
})

describe("删除确认框", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("提前说明不可撤销且会清缓存", async () => {
    const record = {
      id: "s-db-pwd",
      name: "数据库口令",
      content: "x",
      tenantId: "t-default",
      viewer: "admin"
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeleteDialog record={record} onClose={() => {}} onDeleted={() => {}} />
      </QueryClientProvider>
    )

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent(/删除不可撤销/)
    expect(dialog).toHaveTextContent(/清掉该条目的读缓存/)
    await waitFor(() => expect(screen.getByRole("button", { name: /确认删除/ })).toBeInTheDocument())
  })
})

describe("maskSecret", () => {
  it("短串整串遮掉，长串只留首尾两位", () => {
    expect(maskSecret("")).toBe("")
    expect(maskSecret("abcdefgh")).toBe("••••••••")
    expect(maskSecret("abcdefghi")).toBe("ab••••hi")
  })

  it("遮罩长度固定，不随真实长度变（不泄露密钥位数）", () => {
    const short = maskSecret("abcdefghij")
    const long = maskSecret(`${"a".repeat(200)}zz`)
    expect(short.replace(/[^•]/g, "").length).toBe(long.replace(/[^•]/g, "").length)
  })
})
