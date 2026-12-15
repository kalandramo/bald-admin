import type { InboxItem } from "@/shared/api/domain"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useAppStore } from "@/shared/source/app-store"
import { STATE_LABEL } from "./inbox-labels"
import { InboxPage } from "./inbox-page"
import { countUnread } from "./use-inbox"

/**
 * 收件箱页判据（演示数据源）。
 *
 * 这一页的判据重点不在 CRUD，而在三件**只有收件箱才有**的事：
 *  1. 未读计数与「全部已读」的可用性联动（没未读时按钮必须禁用，而不是点了报错）；
 *  2. `revoked` / `unknown` 的记录**不给标已读入口**——前者是发送方语义，后者是脏数据，
 *     误标会把问题藏起来；
 *  3. 演示模式下明说「不接入实时推送」，而不是留一个看起来坏掉的指示灯。
 */

function renderPage(): void {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  })
  render(
    <QueryClientProvider client={queryClient}>
      <InboxPage />
    </QueryClientProvider>
  )
}

function item(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "r-x",
    messageId: "m-x",
    senderUserId: "u-sender",
    title: "标题",
    content: "正文",
    state: "unread",
    readAt: null,
    createdAt: 1797300000000,
    ...overrides
  }
}

describe("收件箱页（演示数据）", () => {
  beforeEach(() => {
    useAppStore.getState().enterDemo()
  })

  it("渲染演示收件记录，未读数进顶部统计", async () => {
    renderPage()
    expect(await screen.findByText("周报已提交")).toBeInTheDocument()
    expect(screen.getByText("旧通知（已撤回）")).toBeInTheDocument()
    // 演示数据 3 条：1 未读 + 1 已读 + 1 已撤回
    expect(screen.getByText(/共 3 条/)).toBeInTheDocument()
    expect(screen.getByText(/1 未读/)).toBeInTheDocument()
  })

  it("「只看未读」筛掉非未读记录", async () => {
    renderPage()
    await screen.findByText("周报已提交")
    fireEvent.click(screen.getByRole("button", { name: "只看未读" }))
    expect(screen.getByText("周报已提交")).toBeInTheDocument()
    expect(screen.queryByText("旧通知（已撤回）")).not.toBeInTheDocument()
    expect(screen.queryByText("权限申请")).not.toBeInTheDocument()
  })

  it("已撤回的记录把「标为已读」禁用（那是发送方语义，不该由收件人改写）", async () => {
    renderPage()
    const revoked = await screen.findByText("旧通知（已撤回）")
    const row = revoked.closest("li")
    expect(row).not.toBeNull()
    const mark = within(row as HTMLElement).getByRole("button", { name: /^标为已读/ })
    expect(mark).toBeDisabled()
    // 演示模式下连移除也禁用（写操作从入口就不可用，与其它页一致）
    expect(within(row as HTMLElement).getByRole("button", { name: /^从收件箱移除/ })).toBeDisabled()
  })

  it("演示模式明说「不接入实时推送」（不留一个像坏掉的指示灯）", async () => {
    renderPage()
    expect(await screen.findByText("演示模式不接入实时推送")).toBeInTheDocument()
    expect(screen.getByText(/演示模式下只读/)).toBeInTheDocument()
  })
})

describe("收件箱状态与计数", () => {
  it("未读计数只数 unread（已撤销与未知都不算）", () => {
    const items = [
      item({ id: "a", state: "unread" }),
      item({ id: "b", state: "read" }),
      item({ id: "c", state: "revoked" }),
      item({ id: "d", state: "unknown" })
    ]
    expect(countUnread(items)).toBe(1)
  })

  it("五种状态各有独立文案，unknown 不借用已读/未读的说法", () => {
    expect(STATE_LABEL.unread).toBe("未读")
    expect(STATE_LABEL.read).toBe("已读")
    expect(STATE_LABEL.revoked).toBe("已撤销")
    expect(STATE_LABEL.deleted).toBe("已移除")
    expect(STATE_LABEL.unknown).toBe("未知状态")
  })
})
