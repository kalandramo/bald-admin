import type { ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * 职位写入的**请求体形状**判据。
 *
 * 为什么单独一条：后端按 `*_set` 位判断「要不要写 0 / false」（2026-12-15 修掉的
 * 静默失效）。前端如果只填值不带位，UI 上就是「点了保存、值没变、也没报错」——
 * 类型检查抓不到，页面渲染判据也抓不到（它不发请求）。所以这里把传输层替换掉，
 * 直接看**发出去的 body**。
 */
const updateSpy = vi.fn(async (_params: unknown, body: Record<string, unknown>) => ({
  position: {
    id: "t-default:pos:x",
    code: "x",
    name: body.name as string,
    type: body.type,
    status: body.status
  }
}))
const createSpy = vi.fn(async (_body: Record<string, unknown>) => ({
  position: { id: "t-default:pos:y", code: "y", name: "新职位" }
}))

vi.mock("@/api/generated/hooks/position-service", () => ({
  positionServiceListPositions: vi.fn(async () => ({ items: [] })),
  positionServiceCreatePosition: (body: Record<string, unknown>) => createSpy(body),
  positionServiceUpdatePosition: (params: unknown, body: Record<string, unknown>) => updateSpy(params, body),
  positionServiceDeletePosition: vi.fn(async () => ({ deleted: "x" }))
}))

const { useCreatePosition, useUpdatePosition } = await import("./use-positions")
const { useAppStore } = await import("@/shared/source/app-store")

function wrapper({ children }: { readonly children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient({
      defaultOptions: {
        queries: { retry: false }
      }
    })}
    >
      {children}
    </QueryClientProvider>
  )
}

const draft = {
  code: "x",
  name: "架构师",
  kind: "leader" as const,
  enabled: true,
  headcount: 0,
  sortOrder: 0,
  level: 0,
  isKeyPosition: false,
  orgUnitCode: "eng",
  reportsToCode: "",
  jobFamily: "技术",
  jobGrade: "P7",
  remark: "",
  description: ""
}

describe("职位更新的请求体", () => {
  beforeEach(() => {
    // 非演示模式才会真的走传输层（这里传输层已被替换掉）
    useAppStore.setState({ source: "live" })
    updateSpy.mockClear()
    createSpy.mockClear()
  })

  it("四个可清零字段都带 *_set 位", async () => {
    const { result } = renderHook(() => useUpdatePosition(), { wrapper })
    result.current.mutate({ code: "x", draft })
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))

    const body = updateSpy.mock.calls[0]?.[1] as Record<string, unknown>
    // 这几条就是「把编制/排序/层级改成 0、取消关键岗位」能真正落库的前提
    expect(body.headcount_set).toBe(true)
    expect(body.sort_order_set).toBe(true)
    expect(body.level_set).toBe(true)
    expect(body.is_key_position_set).toBe(true)
    // 值与位一起发（只有位没有值时后端会写 0，那是另一种错）
    expect(body.headcount).toBe(0)
    expect(body.is_key_position).toBe(false)
  })

  it("枚举按契约形状发送（带 TYPE_/STATUS_ 前缀）", async () => {
    const { result } = renderHook(() => useUpdatePosition(), { wrapper })
    result.current.mutate({ code: "x", draft })
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1))

    const body = updateSpy.mock.calls[0]?.[1] as Record<string, unknown>
    expect(body.type).toBe("TYPE_LEADER")
    expect(body.status).toBe("STATUS_ON")
  })

  it("创建走 create 端点，且不依赖 *_set 位（创建是全量写入）", async () => {
    const { result } = renderHook(() => useCreatePosition(), { wrapper })
    result.current.mutate(draft)
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1))

    const body = createSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(body.code).toBe("x")
    expect(body.type).toBe("TYPE_LEADER")
    expect(body.headcount).toBe(0)
    expect(body.is_key_position).toBe(false)
  })
})
