import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useAppStore } from "@/shared/source/app-store"
import { LanguagesPage } from "./languages-page"

/**
 * 语言管理页的最小接线判据（演示数据源）。
 *
 * 验四件事：列表渲染（含默认标记与停用态）、客户端筛选、只看启用、以及演示模式下
 * 写操作从入口就不可用。样式与排版不在判据范围内。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguagesPage />
    </QueryClientProvider>
  )
}

describe("语言管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("渲染语言列表：默认标记、停用态都在", async () => {
    renderPage()
    expect(await screen.findByText("zh-CN")).toBeInTheDocument()
    expect(screen.getByText("en-US")).toBeInTheDocument()
    // 默认语言用文字徽标标记，不只靠颜色（徽标与列名不同名，避免二义）
    expect(screen.getByText("默认语言")).toBeInTheDocument()
    // 停用条目照样列出
    expect(screen.getByText("ko-KR")).toBeInTheDocument()
    expect(screen.getAllByText("停用").length).toBeGreaterThan(0)
  })

  it("演示模式下写操作从入口就不可用，并给出说明", async () => {
    renderPage()
    await screen.findByText("zh-CN")
    expect(screen.getByRole("button", { name: /新建语言/ })).toBeDisabled()
    expect(screen.getAllByRole("button", { name: "编辑" })[0]).toBeDisabled()
    expect(screen.getAllByRole("button", { name: "删除" })[0]).toBeDisabled()
    expect(screen.getByText(/演示模式下只读/)).toBeInTheDocument()
  })

  it("筛选按代码、名称与本地名匹配", async () => {
    renderPage()
    await screen.findByText("zh-CN")
    fireEvent.change(screen.getByPlaceholderText("筛选：代码 / 名称 / 本地名"), {
      target: { value: "繁体" }
    })
    expect(await screen.findByText("zh-TW")).toBeInTheDocument()
    expect(screen.queryByText("zh-CN")).not.toBeInTheDocument()
  })

  it("只看启用会隐藏停用条目", async () => {
    renderPage()
    await screen.findByText("ko-KR")
    fireEvent.click(screen.getByLabelText("只看启用"))
    expect(screen.queryByText("ko-KR")).not.toBeInTheDocument()
    expect(screen.getByText("zh-CN")).toBeInTheDocument()
  })
})
