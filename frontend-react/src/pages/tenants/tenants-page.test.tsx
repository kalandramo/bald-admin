import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { PROTECTED_TENANT_ID, toTenantList, toTenantRecord, toTenantState, toTenantStatusWire } from "@/shared/api/mapping"
import { useAppStore } from "@/shared/source/app-store"
import { DeleteDialog, TenantsPage } from "./tenants-page"

/**
 * 租户页判据（演示数据源）。这一页独有的三件事：
 *   1. **平台语义**：跨租户全量、不分页——没有分页控件，列表就是全部；
 *   2. **platform 受保护**：删除入口直接禁用（后端也会拒），并且有可访问标记；
 *   3. **四个状态**：冻结（FREEZE）与停用要分开显示，不能都写成「停用」。
 *
 * 另加映射判据：状态读两向、`protected` 标记只认 platform id。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <TenantsPage />
    </QueryClientProvider>
  )
}

describe("租户管理页（演示数据，平台上下文）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("列出全部租户（平台语义，无分页器）", async () => {
    renderPage()
    expect(await screen.findByText("platform")).toBeInTheDocument()
    expect(screen.getByText("t-default")).toBeInTheDocument()
    expect(screen.getByText("t-other")).toBeInTheDocument()
    expect(screen.getByText("t-archive")).toBeInTheDocument()
    // 平台级：不该出现分页按钮
    expect(screen.queryByRole("button", { name: /上一页/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /下一页/ })).toBeNull()
  })

  it("冻结与停用是两个不同的显示（不能都写成「停用」）", async () => {
    renderPage()
    const frozenRow = (await screen.findByText("t-archive")).closest("tr")
    expect(frozenRow).not.toBeNull()
    expect(within(frozenRow as HTMLElement).getByText("冻结")).toBeInTheDocument()
    expect(within(frozenRow as HTMLElement).queryByText("停用")).toBeNull()

    const offRow = screen.getByText("t-other").closest("tr")
    expect(within(offRow as HTMLElement).getByText("停用")).toBeInTheDocument()
    expect(within(offRow as HTMLElement).queryByText("冻结")).toBeNull()
  })

  it("platform 带保护标记，且删除入口被禁用（不是点了才报错）", async () => {
    renderPage()
    const row = (await screen.findByText("platform")).closest("tr")
    expect(row).not.toBeNull()
    // 可访问的保护标记（不是纯图标无语义）
    expect(within(row as HTMLElement).getByLabelText("受保护租户")).toBeInTheDocument()
    // 删除按钮存在但禁用，且无障碍名称说明了原因
    const del = within(row as HTMLElement).getByRole("button", { name: /受保护，不可删除/ })
    expect(del).toBeDisabled()
  })

  it("演示模式下新建/编辑也不可用", async () => {
    renderPage()
    await screen.findByText("platform")
    expect(screen.getByRole("button", { name: /新建租户/ })).toBeDisabled()
    for (const button of screen.getAllByRole("button", { name: /^编辑/ })) {
      expect(button).toBeDisabled()
    }
  })

  it("删除确认框说明「不检查租户下是否还有数据」", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false }
      }
    })
    render(
      <QueryClientProvider client={queryClient}>
        <DeleteDialog
          node={{
            id: "t-other",
            name: "第二租户",
            state: "off",
            remark: "",
            protected: false,
            createdAt: null,
            updatedAt: null
          }}
          onClose={() => {}}
        />
      </QueryClientProvider>
    )
    const dialog = await screen.findByRole("dialog")
    // 这是本域删除的真实风险：租户记录删了，库里它的用户/组织还在但失去归属
    expect(within(dialog).getByText(/不检查/)).toBeInTheDocument()
    expect(within(dialog).getByText(/失去归属/)).toBeInTheDocument()
  })
})

describe("租户状态的映射接缝（纯函数）", () => {
  it("读：四种状态各自对应，未指定/脏值落 unknown", () => {
    expect(toTenantState("STATUS_ON")).toBe("on")
    expect(toTenantState("STATUS_OFF")).toBe("off")
    expect(toTenantState("STATUS_FREEZE")).toBe("freeze")
    expect(toTenantState(undefined)).toBe("unknown")
    expect(toTenantState("STATUS_UNSPECIFIED")).toBe("unknown")
    expect(toTenantState("PAUSED")).toBe("unknown")
  })

  it("写：只发契约里的三种枚举名（UNSPECIFIED 表示「不改」，不该出现）", () => {
    expect(toTenantStatusWire("on")).toBe("STATUS_ON")
    expect(toTenantStatusWire("off")).toBe("STATUS_OFF")
    expect(toTenantStatusWire("freeze")).toBe("STATUS_FREEZE")
  })

  it("protected 只认 platform，别的租户即便名字相似也不标", () => {
    expect(toTenantRecord({ id: PROTECTED_TENANT_ID, name: "平台租户" }).protected).toBe(true)
    expect(toTenantRecord({ id: "t-platformx", name: "仿冒平台" }).protected).toBe(false)
    expect(toTenantRecord({ id: "t-default", name: "默认租户" }).protected).toBe(false)
  })

  it("列表 total 取 items 计数，与契约的 uint32 现值一致", () => {
    const list = toTenantList({
      items: [
        { id: "a", name: "A", status: "STATUS_ON" },
        { id: "b", name: "B" }
      ],
      total: 2
    })
    expect(list.total).toBe(2)
    expect(list.items).toHaveLength(2)
    // 缺 status 的条目落 unknown，而不是被当成「启用」
    expect(list.items[1]?.state).toBe("unknown")
  })
})
