import { z } from "zod"

/**
 * 后端响应的线上契约：字段名逐字对齐 proto（snake_case），这里只校验形状，
 * 转成领域模型见 domain.ts。
 *
 * 后端用 protojson 编码且未开 EmitUnpopulated：为 0 的数字、空串、空数组会整字段
 * 缺失，所以标量一律「可选 + 补默认」；int64 / uint64 在 JSON 里是字符串。
 */
const count = z.number().int().nonnegative().default(0)
const text = z.string().default("")

export const tokenPairSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: text,
  token_type: text,
  expires_at: z.string().optional()
})

export const whoAmISchema = z.object({
  username: text,
  user_id: text,
  tenant_id: text,
  roles: z.array(z.string()).default([]),
  token_type: text
})

export const overviewSchema = z.object({
  user_count: count,
  role_count: count,
  today_login_count: count,
  today_operation_count: count
})

export const loginTrendSchema = z.object({
  points: z.array(z.object({
    date: z.string(),
    count
  })).default([])
})

export const distributionSchema = z.object({
  items: z.array(z.object({
    label: z.string(),
    count
  })).default([])
})

export const auditRecordSchema = z.object({
  id: z.string().min(1),
  tenant_id: text,
  category: text,
  subject: text,
  object: text,
  action: text,
  result: text,
  error: text,
  ip_address: text,
  user_agent: text,
  request_id: text,
  trace_id: text,
  http_method: text,
  path: text,
  status_code: count,
  latency_ms: count,
  session_id: text,
  mfa_status: text,
  table_name: text,
  data_source: text,
  db_user: text,
  sql_text: text,
  affected_rows: count,
  target_type: text,
  target_id: text,
  old_value: text,
  new_value: text,
  time: z.string().optional()
})

/** 分页元数据：total 是 uint64（protojson 输出字符串），其余是 uint32 */
const pagingMetaSchema = z.object({
  total: z.union([
    z.string(),
    z.number()
  ]).optional(),
  total_pages: z.number().optional(),
  current_page: z.number().optional(),
  next_token: z.string().optional(),
  page_size: z.number().optional(),
  current_size: z.number().optional()
})

export const auditListSchema = z.object({
  items: z.array(auditRecordSchema).default([]),
  meta: pagingMetaSchema.optional()
})

export type TokenPairWire = z.infer<typeof tokenPairSchema>
export type WhoAmIWire = z.infer<typeof whoAmISchema>
export type OverviewWire = z.infer<typeof overviewSchema>
export type LoginTrendWire = z.infer<typeof loginTrendSchema>
export type DistributionWire = z.infer<typeof distributionSchema>
export type AuditRecordWire = z.infer<typeof auditRecordSchema>
export type AuditListWire = z.infer<typeof auditListSchema>
