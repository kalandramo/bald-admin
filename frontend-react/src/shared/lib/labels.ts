import type { AuditResult } from "@/shared/api/domain"

/** 审计结果的中文标签 */
const RESULT_LABELS: Record<AuditResult, string> = {
  allow: "允许",
  deny: "拒绝",
  error: "错误",
  unknown: "未知"
}

/** 审计分类的中文标签；后端新增分类时原样显示 */
const CATEGORY_LABELS: Record<string, string> = {
  login: "登录",
  operation: "操作",
  api: "接口",
  data_access: "数据访问",
  permission: "权限变更"
}

/** 动作的中文标签；认不出的动作原样显示 */
const ACTION_LABELS: Record<string, string> = {
  create: "创建",
  update: "更新",
  delete: "删除",
  get: "查询",
  list: "列表",
  export: "导出",
  control: "控制",
  download: "下载",
  upload: "上传",
  login: "登录",
  logout: "登出",
  enable: "启用",
  disable: "停用",
  assign: "分配",
  revoke: "吊销"
}

/** 资源对象的中文标签 */
const OBJECT_LABELS: Record<string, string> = {
  user: "用户",
  role: "角色",
  menu: "菜单",
  dict_entry: "字典项",
  file: "文件",
  message: "消息",
  tenant: "租户",
  plan: "套餐",
  task: "任务",
  permission: "权限",
  secret: "机密",
  org_unit: "组织",
  auth: "认证",
  position: "岗位"
}

export function resultLabel(result: AuditResult): string {
  return RESULT_LABELS[result]
}

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action
}

export function objectLabel(object: string): string {
  return OBJECT_LABELS[object] ?? object
}
