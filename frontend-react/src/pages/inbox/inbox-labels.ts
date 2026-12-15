import type { InboxState } from "@/shared/api/domain"
import type { StreamState } from "@/shared/events/notification-stream"

/** 状态的可见文字。`unknown` 单独成档：不猜成已读或未读（后端历史脏数据确实存在）。 */
export const STATE_LABEL: Record<InboxState, string> = {
  unread: "未读",
  read: "已读",
  deleted: "已移除",
  revoked: "已撤销",
  unknown: "未知状态"
}

/**
 * 推送指示灯的文案。三种非 open 状态要分开说，因为它们对用户是**不同的事**：
 *  - closed：没连上（SSE 段未启用 / 401 / 网络断了）——收件箱仍可手动刷新；
 *  - connecting：正在连，别让人以为已经实时了；
 *  - open：真在推。
 *
 * 尤其重要的一条：本仓 SSE 段**默认整段注释掉**（配置里不写就没有），所以
 * 「没有实时推送」是常态而不是故障，文案不能写成错误口吻。
 */
export function streamLabel(state: StreamState): string {
  switch (state) {
    case "open":
      return "实时推送已连接"
    case "connecting":
      return "正在连接推送…"
    default:
      return "未接入实时推送（可手动刷新）"
  }
}
