import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { z } from "zod"
import { useAppStore } from "@/shared/source/app-store"
import { DictPage } from "./dict-page"

/**
 * 字典管理页的最小接线判据（演示数据源）。
 *
 * 这一页与其它页的区别是**选中项在 URL 里**（`?type=gender`），所以测试必须真的
 * 跑在 router 上，否则「URL 决定右栏内容」这条最容易回归的性质无法判：
 *
 *   - 类型按 sort_order 升序、停用态可见；
 *   - URL 带 `type` 时右栏直接是对应条目（刷新/分享可复现）；
 *   - URL 没有 `type` 时自动选中第一条，不是「左有右空」；
 *   - `numeric` 未设置显示「—」、真值 0 显示 0（两者不是一回事）；
 *   - 演示模式下写操作从入口就不可用。
 *
 * 样式与排版不在判据范围内。
 */
const dictSearchSchema = z.object({
  type: z.string().max(64).optional().catch(undefined)
})

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  // 页面用 `from: "/app/dicts"` 取 search（生产路由树里它挂在 id 为 app 的父路由下），
  // 测试必须复刻这个 id，否则 TanStack 找不到匹配的 active match。父路由不渲染 shell，
  // 只作为一个 id 节点存在。
  const rootRoute = createRootRoute()
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "app"
  })
  const dictsRoute = createRoute({
    getParentRoute: () => appRoute,
    path: "/dicts",
    validateSearch: dictSearchSchema,
    component: DictPage
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([dictsRoute])
    ]),
    history: createMemoryHistory({
      initialEntries: [path]
    })
  })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return { ...view, router }
}

describe("字典管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("类型按排序号升序渲染，停用态可见", async () => {
    renderAt("/dicts?type=gender")

    expect(await screen.findByRole("button", { name: /性别/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /状态/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /是否/ })).toBeInTheDocument()

    // 三组都在，且「性别」在「状态」之前（升序 1 < 2）
    const list = screen.getByRole("list")
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent("性别")
    expect(items[1]).toHaveTextContent("状态")
  })

  it("uRL 的 type 决定右栏条目", async () => {
    renderAt("/dicts?type=status")

    // status 组有三条：on / off / frozen。按「值」列断言——标签列与启用列
    // 都可能出现「启用」这类词，逐字匹配会撞车。
    expect(await screen.findByText("frozen")).toBeInTheDocument()
    const rows = screen.getAllByRole("row").slice(1) // 去掉表头
    expect(rows).toHaveLength(3)
    expect(rows.map(row => within(row).getAllByRole("cell")[0]?.textContent))
      .toEqual(["on", "off", "frozen"])
    // gender 的条目不应出现
    expect(screen.queryByText("male")).not.toBeInTheDocument()
  })

  it("uRL 没有 type 时自动选中第一条，不留空右栏", async () => {
    renderAt("/dicts")

    // gender 是 sort_order 最小的一条，应被自动选中
    expect(await screen.findByText("男")).toBeInTheDocument()
    expect(screen.getByText("女")).toBeInTheDocument()
  })

  it("未设置的数值显示「—」，真值 3 与未设置不是一回事", async () => {
    // gender 组：male/female 无 numeric，unknown 的 numeric = 3。
    // 数值列按位置取（第 3 列），否则「3」会和排序列的「3」撞车。
    renderAt("/dicts?type=gender")
    expect(await screen.findByText("unknown")).toBeInTheDocument()

    function numericCell(value: string): string {
      const row = screen.getByText(value).closest("tr")
      expect(row).not.toBeNull()
      return within(row as HTMLElement).getAllByRole("cell")[2]?.textContent ?? ""
    }

    // 真值 3 必须显示 3，不能显示成「未设置」的占位符
    expect(numericCell("unknown")).toBe("3")
    // 没有 numeric 的两个：数值列显示占位符，而不是 0
    expect(numericCell("male")).toBe("—")
    expect(numericCell("female")).toBe("—")
  })

  it("演示模式下写操作从入口就不可用", async () => {
    renderAt("/dicts?type=gender")
    expect(await screen.findByText("男")).toBeInTheDocument()

    expect(screen.getByText(/演示模式下只读/)).toBeInTheDocument()
    // 新建条目 / 编辑 / 删除 都是 disabled（不是点了没反应）
    expect(screen.getByRole("button", { name: /新建条目/ })).toBeDisabled()
    const editButtons = screen.getAllByRole("button", { name: /^编辑条目/ })
    expect(editButtons.length).toBeGreaterThan(0)
    for (const button of editButtons) {
      expect(button).toBeDisabled()
    }
  })

  it("点击类型会把选中项写进地址栏（刷新/分享可复现）", async () => {
    const { router } = renderAt("/dicts?type=gender")
    // 按可见文字定位（accessible name 由两段相邻节点拼成，正则容易受空格影响）
    const statusButton = (await screen.findByText("状态")).closest("button")
    expect(statusButton).not.toBeNull()
    fireEvent.click(statusButton as HTMLElement)

    // 视图切到 status 只是必要条件；这条判的是**地址栏**也变了。
    // 反例（本轮实测踩到）：只给 search 不给 to，TanStack 不重写 URL，
    // 于是右栏已切换、URL 仍停在 /dicts——刷新后回到第一条，分享出去也对不上。
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ type: "status" })
    })
    expect(router.state.location.pathname).toBe("/dicts")
  })

  it("左栏筛选不改变选中项，只收窄列表", async () => {
    renderAt("/dicts?type=gender")
    expect(await screen.findByRole("button", { name: /状态/ })).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText("筛选类型"), {
      target: { value: "是否" }
    })

    expect(screen.queryByRole("button", { name: /状态/ })).not.toBeInTheDocument()
    // 选中的 gender 仍在右栏（筛选左栏不影响右栏已选类型）
    expect(screen.getByText("男")).toBeInTheDocument()
  })
})
