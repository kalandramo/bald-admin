import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { toOrgUnitKind, toOrgUnitTypeWire } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"
import { DeleteDialog, OrgUnitsPage } from "./org-units-page"

/**
 * 组织单元页的接线判据（演示数据源）。
 *
 * 本页与其它页的关键差别是**懒加载**：首屏只有根节点，子节点要展开才取。判据盯四件事：
 *   1. 首屏只渲染根节点，子节点不出现（证明没有一次性拉全树）；
 *   2. 展开后才出现直接子节点，且**不递归**展开孙节点；
 *   3. 停用节点与「有子节点不能删」的提示可见；
 *   4. 演示模式下写操作从入口就不可用。
 *
 * 另附两条纯函数判据（枚举归一/回写形状），因为那是本域最容易静默出错的接缝。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <OrgUnitsPage />
    </QueryClientProvider>
  )
}

describe("组织单元页（演示数据，懒加载树）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("首屏只渲染根节点，且**真的没有发子节点请求**", async () => {
    // 懒加载的本质是「不发请求」，不是「不渲染」——预取了却不渲染同样浪费带宽，
    // 且会随节点数线性膨胀。所以这里盯请求次数，而不是只盯文本是否出现。
    const world = getDemoWorld()
    const childrenSpy = vi.spyOn(world, "orgUnitChildren")
    const rootsSpy = vi.spyOn(world, "orgUnitRoots")

    renderPage()
    expect(await screen.findByText("Acme 集团")).toBeInTheDocument()
    expect(screen.getByText("前沿实验室")).toBeInTheDocument()

    expect(rootsSpy).toHaveBeenCalledTimes(1)
    expect(childrenSpy).toHaveBeenCalledTimes(0)
    // 顺带确认没有渲染出来（渲染了却没请求是另一种 bug）
    expect(screen.queryByText("研发中心")).toBeNull()

    childrenSpy.mockRestore()
    rootsSpy.mockRestore()
  })

  it("展开节点才发那一次请求，且不递归展开孙节点", async () => {
    const world = getDemoWorld()
    const childrenSpy = vi.spyOn(world, "orgUnitChildren")

    renderPage()
    const acmeRow = (await screen.findByText("Acme 集团")).closest("tr")
    expect(acmeRow).not.toBeNull()

    fireEvent.click(within(acmeRow as HTMLElement).getByRole("button", { name: /展开Acme 集团/ }))

    // 直接子节点：研发中心 / 销售中心
    expect(await screen.findByText("研发中心")).toBeInTheDocument()
    expect(screen.getByText("销售中心")).toBeInTheDocument()
    // 只为被展开的那一个节点取了子节点（别的根没有）
    expect(childrenSpy).toHaveBeenCalledTimes(1)
    expect(childrenSpy).toHaveBeenCalledWith("acme")
    // 孙节点（平台部挂在研发中心下）仍未加载——children 接口不递归
    expect(screen.queryByText("平台部")).toBeNull()

    childrenSpy.mockRestore()
  })

  it("停用节点带停用标记", async () => {
    renderPage()
    // 展开两层才够到 遗留系统部：它在研发中心（acme 的直接子）下面
    const acmeRow = (await screen.findByText("Acme 集团")).closest("tr")
    fireEvent.click(within(acmeRow as HTMLElement).getByRole("button", { name: /展开Acme 集团/ }))

    const engRow = (await screen.findByText("研发中心")).closest("tr")
    fireEvent.click(within(engRow as HTMLElement).getByRole("button", { name: /展开研发中心/ }))

    const legacyRow = (await screen.findByText("遗留系统部")).closest("tr")
    expect(legacyRow).not.toBeNull()
    expect(within(legacyRow as HTMLElement).getByText("停用")).toBeInTheDocument()
  })

  it("删除对话框提前说明「有子节点会被拒绝」", async () => {
    // 单独渲染对话框：演示模式下整页的删除入口是禁用的（见上一条判据），
    // 而这段文案必须能在「用户点下去之前」被看到，所以直接测组件。
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false }
      }
    })
    render(
      <QueryClientProvider client={queryClient}>
        <DeleteDialog
          node={{
            id: "t-default:acme",
            code: "acme",
            name: "Acme 集团",
            kind: "company",
            parentCode: "",
            path: "/acme",
            enabled: true,
            sortOrder: 1,
            leaderId: "",
            leaderName: "",
            remark: "",
            description: "",
            createdAt: null,
            updatedAt: null
          }}
          onClose={() => {}}
        />
      </QueryClientProvider>
    )

    const dialog = await screen.findByRole("dialog")
    // 关键：不能只说「确认删除」——用户点下去之前就得知道本域不级联
    expect(within(dialog).getByText(/org\/has_children/)).toBeInTheDocument()
    expect(within(dialog).getByText(/不做级联删除/)).toBeInTheDocument()
  })

  it("演示模式下写操作从入口就不可用", async () => {
    renderPage()
    await screen.findByText("Acme 集团")
    expect(screen.getByRole("button", { name: /新建根节点/ })).toBeDisabled()
    for (const button of screen.getAllByRole("button", { name: /^删除/ })) {
      expect(button).toBeDisabled()
    }
  })

  it("根节点分页信息来自 meta.total（契约里是字符串）", async () => {
    renderPage()
    await screen.findByText("Acme 集团")
    // 演示数据 2 个根：acme / lab —— 若把 meta.total 当数字直接用会得 NaN
    expect(screen.getByText(/共\s*2\s*个根节点/)).toBeInTheDocument()
  })
})

describe("组织单元的枚举接缝（纯函数）", () => {
  it("读：带前缀与裸名都归一，未知落 unknown", () => {
    expect(toOrgUnitKind("TYPE_COMPANY")).toBe("company")
    expect(toOrgUnitKind("COMPANY")).toBe("company")
    expect(toOrgUnitKind("TYPE_BRANCH")).toBe("branch")
    expect(toOrgUnitKind(undefined)).toBe("unknown")
    expect(toOrgUnitKind("WEIRD")).toBe("unknown")
  })

  it("写：回写必须是带前缀的枚举值（裸名会被 protojson 忽略）", () => {
    // 值与生成物一致：CreateOrgUnitRequestType.TYPE_COMPANY === 'TYPE_COMPANY'
    expect(toOrgUnitTypeWire("company")).toBe("TYPE_COMPANY")
    expect(toOrgUnitTypeWire("division")).toBe("TYPE_DIVISION")
    expect(toOrgUnitTypeWire("unknown")).toBe("TYPE_UNSPECIFIED")
  })
})
