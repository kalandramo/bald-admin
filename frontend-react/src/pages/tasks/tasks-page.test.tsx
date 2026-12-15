import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { TaskType } from "@/api/generated/model"
import { useAppStore } from "@/shared/source/app-store"
import { KIND_OPTIONS } from "./task-kinds"
import { TasksPage } from "./tasks-page"

/**
 * 任务管理页的最小接线判据（演示数据源）。
 *
 * 这页不是纯 CRUD，判据盯的是「容易被误读的三处语义」而不是样式：
 *   1. `running` 与 `enable` 是两件事——停用但仍在运行的组合必须各自显示；
 *   2. 类型为空时给的是「本进程无注册处理器」这一解释，不是「没有类型」；
 *   3. 演示模式下启停/编辑/删除从入口就不可用（不是点了没反应）。
 */
function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <TasksPage />
    </QueryClientProvider>
  )
}

describe("任务管理页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.setState({ source: "demo" })
  })

  it("渲染任务列表与类型标签", async () => {
    renderPage()
    expect(await screen.findByText("cleanup")).toBeInTheDocument()
    expect(screen.getByText("digest")).toBeInTheDocument()
    expect(screen.getByText("warmup")).toBeInTheDocument()
    // 类型列显示中文标签，不是契约里的裸串
    expect(screen.getAllByText("周期").length).toBeGreaterThan(0)
    expect(screen.getByText("延时")).toBeInTheDocument()
  })

  it("运行中与启用是两列，三种组合各自独立显示", async () => {
    renderPage()
    const row = async (typeName: string): Promise<HTMLElement> => {
      const cell = await screen.findByText(typeName)
      const tr = cell.closest("tr")
      expect(tr).not.toBeNull()
      return tr as HTMLElement
    }

    // 启用 + 运行中
    const cleanRow = await row("cleanup")
    within(cleanRow).getByText("启用")
    within(cleanRow).getByText("运行中")

    // **启用但未运行**——最能区分两列的一格：enable 为真、running 缺席（protojson
    // 省略 false）。若实现用 enable 兜底 running，这一格会错显成「运行中」。
    const digestRow = await row("digest")
    within(digestRow).getByText("启用")
    within(digestRow).getByText("未运行")

    // 停用 + 未运行：停用标记不能因为「没在跑」而消失
    const warmRow = await row("warmup")
    within(warmRow).getByText("停用")
    within(warmRow).getByText("未运行")
  })

  it("cron 只在周期任务上出现，延时任务显示占位", async () => {
    renderPage()
    await screen.findByText("cleanup")
    expect(screen.getByText("0 3 * * *")).toBeInTheDocument()
    // warmup 是 DELAY，没有 cron → 显示「—」而不是空单元格
    expect(screen.getAllByText("—").length).toBeGreaterThan(0)
  })

  it("类型为空时解释成因（无注册处理器），不是「没有类型」", async () => {
    renderPage()
    // 用成因文案定位（「已注册处理器类型：」是它的兄弟 span，会一起命中）
    const hint = await screen.findByText(/无（本进程没有注册任何任务处理器/)
    expect(hint.textContent).toContain("503")
    expect(hint.textContent).not.toContain("还没有任务类型")
  })

  it("演示模式下启停/编辑/删除从入口就不可用", async () => {
    renderPage()
    await screen.findByText("cleanup")

    for (const button of screen.getAllByRole("button", { name: /^(启动|停止)任务 / })) {
      expect(button).toBeDisabled()
    }
    for (const button of screen.getAllByRole("button", { name: /^编辑任务 / })) {
      expect(button).toBeDisabled()
    }
    for (const button of screen.getAllByRole("button", { name: /^删除任务 / })) {
      expect(button).toBeDisabled()
    }
    // 新建与三个批量动作同样禁用
    expect(screen.getByRole("button", { name: /新建任务/ })).toBeDisabled()
    for (const label of ["启动全部", "停止全部", "重启全部"]) {
      expect(screen.getByRole("button", { name: label })).toBeDisabled()
    }
  })

  it("筛选只收窄列表，不改变条数口径以外的东西", async () => {
    renderPage()
    await screen.findByText("cleanup")
    fireEvent.change(screen.getByPlaceholderText("筛选：类型名 / 类型 / 说明"), {
      target: { value: "warm" }
    })
    expect(screen.getByText("warmup")).toBeInTheDocument()
    expect(screen.queryByText("cleanup")).not.toBeInTheDocument()
    // 计数栏改为「显示 N」，说明是客户端筛选
    expect(screen.getByText(/显示 1/)).toBeInTheDocument()
  })
})

describe("任务类型的封闭集来自生成物", () => {
  it("页面选项 == 生成枚举去掉 UNSPECIFIED（不漏、不夹带）", () => {
    const fromGenerated = Object.values(TaskType).filter(v => v !== TaskType.TASK_TYPE_UNSPECIFIED)
    const fromPage = KIND_OPTIONS.map(option => option.value)

    // 不漏：契约新增类型而页面没跟上时，这里会红
    expect([...fromPage].sort()).toEqual([...fromGenerated].sort())
    // 不夹带：UNSPECIFIED 不是一种任务类型，不能出现在选择器里（后端对它回 400）
    expect(fromPage).not.toContain(TaskType.TASK_TYPE_UNSPECIFIED)
  })

  it("每个选项都有可读标签（不是把枚举名直接甩给用户）", () => {
    for (const option of KIND_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(0)
      expect(option.label).not.toBe(option.value)
    }
  })
})
