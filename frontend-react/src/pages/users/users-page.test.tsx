import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useAppStore } from "@/shared/source/app-store"
import { UsersPage } from "./users-page"

/**
 * 用户管理页的最小接线判据（演示数据源）。
 *
 * 验的是「页面真的能读到数据并渲染」而不是「样式对不对」：数据来自
 * getDemoWorld().users()，经 toUserPage 映射后进表格。写操作在演示模式下
 * 必须明确禁用——不是点了没反应，而是从入口就不可用。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <UsersPage />
    </QueryClientProvider>
  )
}

describe("用户管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("渲染演示用户列表", async () => {
    renderPage()
    expect(await screen.findByText("u-admin")).toBeInTheDocument()
    expect(screen.getByText("alice")).toBeInTheDocument()
    expect(screen.getByText("carol")).toBeInTheDocument()
    // 角色以标签形式出现
    expect(screen.getAllByText("viewer").length).toBeGreaterThan(0)
  })

  it("演示模式下写操作从入口就不可用，并给出说明", async () => {
    renderPage()
    await screen.findByText("u-admin")
    expect(screen.getByRole("button", { name: /新建用户/ })).toBeDisabled()
    expect(screen.getByText(/演示模式下只读/)).toBeInTheDocument()
  })

  it("筛选按用户名、ID 与角色匹配", async () => {
    renderPage()
    await screen.findByText("u-admin")
    const input = screen.getByPlaceholderText("筛选：用户名 / ID / 角色")
    input.focus()
    // 直接改值并触发 change，走与真实输入相同的路径
    const { fireEvent } = await import("@testing-library/react")
    fireEvent.change(input, {
      target: { value: "carol" }
    })
    expect(await screen.findByText("u-carol")).toBeInTheDocument()
    expect(screen.queryByText("u-admin")).not.toBeInTheDocument()
  })
})
