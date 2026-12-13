import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useAppStore } from "@/shared/source/app-store"
import { MenuPage } from "./menu-page"

/**
 * 菜单管理页的最小接线判据（演示数据源）。
 *
 * 验的是「树真的读进来了、层级与停用态看得见、写操作在演示模式下从入口就不可用」，
 * 以及「筛选命中深层节点时不会把它藏在折叠里」。样式不在判据范围内。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MenuPage />
    </QueryClientProvider>
  )
}

describe("菜单管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("渲染整棵树：根节点、子节点与按钮节点都在", async () => {
    renderPage()
    expect(await screen.findByText("m-sys")).toBeInTheDocument()
    expect(screen.getByText("系统管理")).toBeInTheDocument()
    // 第二层
    expect(screen.getByText("m-sys-user")).toBeInTheDocument()
    // 第三层的按钮节点（证明 children 递归被渲染，不是只有第一层）
    expect(screen.getByText("m-sys-user-create")).toBeInTheDocument()
    expect(screen.getByText("按钮")).toBeInTheDocument()
  })

  it("停用节点在树里也标出来", async () => {
    renderPage()
    await screen.findByText("m-content-lang")
    expect(screen.getAllByText("停用").length).toBeGreaterThan(0)
  })

  it("演示模式下写操作从入口就不可用，并给出说明", async () => {
    renderPage()
    await screen.findByText("m-sys")
    expect(screen.getByRole("button", { name: /新建根节点/ })).toBeDisabled()
    expect(screen.getAllByRole("button", { name: "编辑" })[0]).toBeDisabled()
    expect(screen.getAllByRole("button", { name: "删除" })[0]).toBeDisabled()
    expect(screen.getByText(/演示模式下只读/)).toBeInTheDocument()
  })

  it("筛选命中深层节点时，祖先链仍在且子节点可见", async () => {
    renderPage()
    await screen.findByText("m-sys")
    fireEvent.change(screen.getByPlaceholderText("筛选：标题 / 名称 / ID / 路径"), {
      target: { value: "语言" }
    })
    expect(await screen.findByText("m-content-lang")).toBeInTheDocument()
    // 祖先（内容）保留，作为到达路径
    expect(screen.getByText("内容")).toBeInTheDocument()
    // 不相关的整支被剪掉
    expect(screen.queryByText("m-sys-user")).not.toBeInTheDocument()
  })

  it("折叠根节点后子孙不可见，展开恢复", async () => {
    renderPage()
    await screen.findByText("m-sys-user")
    fireEvent.click(screen.getByRole("button", { name: "折叠系统管理" }))
    expect(screen.queryByText("m-sys-user")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "展开系统管理" }))
    expect(await screen.findByText("m-sys-user")).toBeInTheDocument()
  })
})
