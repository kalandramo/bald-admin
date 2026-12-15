import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * 租户页在 **live 模式**下的保护行为。
 *
 * 为什么单独成文件：演示模式下所有写操作本来就是禁用的，所以「platform 的删除按钮
 * 是否禁用」在演示态**测不出原因**——去掉 `protected` 判断它照样是 disabled，
 * 变异不会红（这是 2026-12-15 写判据时实测到的盲区）。这里把 source 切成 live、
 * 把传输层换成假数据，于是「禁用」只可能来自 protected。
 */
const listSpy = vi.fn(async () => ({
  items: [
    {
      id: "platform",
      name: "平台租户",
      status: "STATUS_ON",
      created_at: "2026-01-02T00:00:00Z"
    },
    {
      id: "t-other",
      name: "第二租户",
      status: "STATUS_OFF",
      created_at: "2026-01-02T00:00:00Z"
    }
  ],
  total: 2
}))

vi.mock("@/api/generated/hooks/tenant-service", () => ({
  tenantServiceListTenants: () => listSpy(),
  tenantServiceCreateTenant: vi.fn(),
  tenantServiceUpdateTenant: vi.fn(),
  tenantServiceDeleteTenant: vi.fn()
}))

const { TenantsPage } = await import("./tenants-page")
const { useAppStore } = await import("@/shared/source/app-store")

function renderLive() {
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

describe("租户页 · live 模式下的保护语义", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "live" })
    listSpy.mockClear()
  })

  it("可写模式下：platform 的删除仍禁用（原因只能是 protected）", async () => {
    renderLive()
    const platformRow = (await screen.findByText("platform")).closest("tr")
    expect(platformRow).not.toBeNull()
    // 先证明这个模式下**别的**删除是可点的，否则「禁用」可能只是整体禁用造成的
    const otherRow = screen.getByText("t-other").closest("tr")
    const otherDelete = within(otherRow as HTMLElement).getByRole("button", { name: /^删除/ })
    expect(otherDelete).toBeEnabled()

    const platformDelete = within(platformRow as HTMLElement).getByRole("button", {
      name: /受保护，不可删除/
    })
    expect(platformDelete).toBeDisabled()
  })

  it("可写模式下：新建入口开放（对照组，证明 live 模式真的可写）", async () => {
    renderLive()
    await screen.findByText("platform")
    expect(screen.getByRole("button", { name: /新建租户/ })).toBeEnabled()
  })
})
