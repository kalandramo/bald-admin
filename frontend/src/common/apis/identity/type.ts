// 身份凭证域 REST 类型（contract 由 api/protos/identity/v1/identity.proto 派生）。
// 字段名对齐 proto json_name；created_at 为 RFC3339 字符串（D5 时间戳口径）。

/** 用户凭证（不含明文密码） */
export interface Credential {
  id: string
  user_id: string
  tenant_id: string
  identity_type: string
  identifier: string
  credential_type: string
  status: string
  created_at?: string
}

/** 登录策略 */
export interface LoginPolicy {
  id: string
  tenant_id: string
  target_id?: string
  type: string
  method: string
  value: string
  reason?: string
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

/** 凭证校验响应（恒 200，valid 为业务结果） */
export interface VerifyResponse {
  valid: boolean
  user_id: string
}
