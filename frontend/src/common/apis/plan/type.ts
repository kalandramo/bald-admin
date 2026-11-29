// 套餐配额域 REST 类型（contract 由 api/protos/plan/v1/plan.proto 派生）。
// 字段名对齐 proto json_name；quota_value 按 protojson uint64 规范为字符串。

/** 套餐 */
export interface Plan {
  id: string
  name: string
  version?: string
  expiry_policy?: string
  data_retention_days?: number
  status: string
  remark?: string
}

/** 套餐模块 */
export interface PlanModule {
  id: string
  plan_id: string
  module: string
}

/** 套餐配额 */
export interface PlanQuota {
  id: string
  plan_id: string
  quota_type: string
  quota_value: string
}

/** 创建套餐请求：code 与 Plan 字段同层平铺（handler 内嵌 struct） */
export interface CreatePlanRequest extends Omit<Plan, "id"> {
  code: string
}

/** 列表响应 */
export interface ListResponse<T> {
  items: T[]
}

/** 变更确认响应 */
export interface MutationResponse {
  message: string
}
