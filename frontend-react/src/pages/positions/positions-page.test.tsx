import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { toPositionKind, toPositionStatusWire, toPositionTypeWire } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"
import { DeleteDialog, PositionsPage } from "./positions-page"
import { countReportsTo, usePositions } from "./use-positions"

/**
 * 职位页判据（演示数据源）。盯的是这一页独有的两件事，而不是样式：
 *   1. 两个引用（所属组织 / 汇报上级）都已回填名称——它们是契约的回填字段，
 *      不显示名字等于让用户看 code；
 *   2. 删除确认框**在有下级时说明悬挂引用**（接口不做引用检查）。
 *
 * 另加一条纯函数判据：`countReportsTo` 是那段提示的数源，数错会让提示说谎。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <PositionsPage />
    </QueryClientProvider>
  )
}

describe("职位管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("列表同时显示职位名与其引用名称", async () => {
    renderPage()
    // 用 code 定位行：职位名会同时出现在「名称」列与别人的「汇报上级」列，不唯一
    const row = (await screen.findByText("eng_dev")).closest("tr")
    expect(row).not.toBeNull()
    // 同一行里：所属组织回填名（platform → 平台部）与汇报上级回填名（eng_head → 研发负责人）
    expect(within(row as HTMLElement).getByText("平台部")).toBeInTheDocument()
    expect(within(row as HTMLElement).getByText("研发负责人")).toBeInTheDocument()
  })

  it("关键岗位与停用是两个独立信号，同一条目可同时具备", async () => {
    renderPage()
    const row = (await screen.findByText("遗留系统负责人")).closest("tr")
    expect(row).not.toBeNull()
    // 停用标记
    expect(within(row as HTMLElement).getByText("停用")).toBeInTheDocument()
    // 关键岗位图标（aria-label 而非纯颜色）
    expect(within(row as HTMLElement).getByLabelText("关键岗位")).toBeInTheDocument()
  })

  it("演示模式下写操作从入口就不可用", async () => {
    renderPage()
    await screen.findByText("eng_dev")
    expect(screen.getByRole("button", { name: /新建职位/ })).toBeDisabled()
    for (const button of screen.getAllByRole("button", { name: /^删除/ })) {
      expect(button).toBeDisabled()
    }
  })

  it("删除确认框：有下级时说明悬挂引用与受影响人数", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false }
      }
    })
    render(
      <QueryClientProvider client={queryClient}>
        <DeleteDialog
          node={{
            id: "t-default:pos:eng_head",
            code: "eng_head",
            name: "研发负责人",
            kind: "manager",
            enabled: true,
            headcount: 1,
            sortOrder: 1,
            level: 2,
            isKeyPosition: true,
            orgUnitCode: "eng",
            orgUnitName: "研发中心",
            reportsToCode: "",
            reportsToName: "",
            jobFamily: "技术",
            jobGrade: "M2",
            remark: "",
            description: "",
            createdAt: null,
            updatedAt: null
          }}
          reportsCount={3}
          onClose={() => {}}
        />
      </QueryClientProvider>
    )

    const dialog = await screen.findByRole("dialog")
    // 必须点明「接口不做引用检查」——这是本域删删的已知风险，不能只说「确认删除」
    expect(within(dialog).getByText(/不做引用检查/)).toBeInTheDocument()
    expect(within(dialog).getByText(/悬挂引用/)).toBeInTheDocument()
    // 受影响人数来自 countReportsTo，显示为 3
    expect(within(dialog).getByText("3")).toBeInTheDocument()
  })

  it("删除确认框：没有下级时明确说不会留下悬挂引用", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false }
      }
    })
    render(
      <QueryClientProvider client={queryClient}>
        <DeleteDialog
          node={{
            id: "t-default:pos:intern",
            code: "intern",
            name: "实习生",
            kind: "intern",
            enabled: true,
            headcount: 0,
            sortOrder: 10,
            level: 1,
            isKeyPosition: false,
            orgUnitCode: "platform",
            orgUnitName: "平台部",
            reportsToCode: "eng_dev",
            reportsToName: "研发工程师",
            jobFamily: "技术",
            jobGrade: "",
            remark: "",
            description: "",
            createdAt: null,
            updatedAt: null
          }}
          reportsCount={0}
          onClose={() => {}}
        />
      </QueryClientProvider>
    )

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/没有职位汇报给它/)).toBeInTheDocument()
  })
})

describe("职位的映射接缝（纯函数）", () => {
  it("枚举读：带前缀与裸名都认，未知落 unknown", () => {
    expect(toPositionKind("TYPE_MANAGER")).toBe("manager")
    expect(toPositionKind("MANAGER")).toBe("manager")
    expect(toPositionKind(undefined)).toBe("unknown")
    expect(toPositionKind("WAT")).toBe("unknown")
  })

  it("枚举写：值与生成常量一致（带前缀）", () => {
    expect(toPositionTypeWire("regular")).toBe("TYPE_REGULAR")
    expect(toPositionTypeWire("unknown")).toBe("TYPE_UNSPECIFIED")
    expect(toPositionStatusWire(true)).toBe("STATUS_ON")
    expect(toPositionStatusWire(false)).toBe("STATUS_OFF")
  })

  it("countReportsTo 数的是「汇报给它的职位数」，不是自己", () => {
    const items = [
      { reportsToCode: "" },
      { reportsToCode: "a" },
      { reportsToCode: "a" },
      { reportsToCode: "b" }
    ]
    expect(countReportsTo(items, "a")).toBe(2)
    expect(countReportsTo(items, "b")).toBe(1)
    expect(countReportsTo(items, "missing")).toBe(0)
  })

  it("演示世界的职位数据把两个引用都回填了名称", () => {
    const wire = getDemoWorld().positions()
    for (const item of wire.items ?? []) {
      if ((item.org_unit_id ?? "") !== "") {
        expect(item.org_unit_name ?? "").not.toBe("")
      }
      if ((item.reports_to_position_id ?? "") !== "") {
        expect(item.reports_to_position_name ?? "").not.toBe("")
      }
    }
  })
})

describe("职位列表 hook（演示数据）的读数", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("total 与 items 一致，且 headcount 缺省显示为 0 而不是丢掉该行", () => {
    function Probe() {
      const list = usePositions()
      if (list.data === undefined) {
        return <p>loading</p>
      }
      const intern = list.data.items.find(item => item.code === "intern")
      return (
        <p>
          {`total=${list.data.total} items=${list.data.items.length} internHeadcount=${intern?.headcount}`}
        </p>
      )
    }
    render(
      <QueryClientProvider client={new QueryClient({
        defaultOptions: {
          queries: { retry: false }
        }
      })}
      >
        <Probe />
      </QueryClientProvider>
    )
    return screen.findByText(/^total=6 items=6 internHeadcount=0$/).then(el => expect(el).toBeInTheDocument())
  })
})
