// 站内消息域 REST 类型（contract 由 api/protos/message/v1/message.proto 派生）。
// 字段名对齐 proto json_name；created_at/read_at 为 RFC3339 字符串（D5 时间戳口径）。

/** 消息 */
export interface Message {
  id: string
  title: string
  content: string
  status: string
  type: string
  sender_id?: string
  sender_name?: string
  category_id?: string
  created_at?: string
}

/** 发送结果 */
export interface SendResult {
  message_id: string
  delivered: number
  failed: number
  broadcast: boolean
}

/** 消息分类 */
export interface Category {
  id: string
  name: string
  code: string
  sort_order: number
  enabled: boolean
  remark?: string
}

/** 收件人（收件箱条目） */
export interface Recipient {
  id: string
  message_id: string
  recipient_user_id: string
  sender_user_id?: string
  title: string
  content: string
  status: string
  read_at?: string
  created_at?: string
}

/** 列表响应 */
export interface ListResponse<T> {
  items: T[]
}

/** 计数响应 */
export interface CountResponse {
  total: number
}

/** 变更确认响应 */
export interface MutationResponse {
  message: string
}
