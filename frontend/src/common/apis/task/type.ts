// 任务调度域 REST 类型（contract 由 api/protos/task/v1/task.proto 派生）。
// 字段名对齐 proto json_name；created_at 为 RFC3339 字符串（D5 时间戳口径）。

/** 任务 */
export interface Task {
  id: string
  type_name: string
  type: string
  cron_spec?: string
  task_payload?: string
  enable: boolean
  task_options?: string
  remark?: string
  running: boolean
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
