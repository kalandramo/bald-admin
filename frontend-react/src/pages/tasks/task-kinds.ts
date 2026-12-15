import type { TaskKind } from "@/shared/api/domain"
import { TaskType } from "@/api/generated/model"

/**
 * 任务类型的**唯一选项表**（页面用它渲染选择器，判据用它核对封闭集）。
 *
 * 值为生成物的枚举常量（`TaskType`），不写字面量：契约新增一种任务类型时这里
 * 会缺选项（判据 `页面选项 == 生成枚举去掉 UNSPECIFIED` 会红），而不是静默少一项。
 *
 * 单独成文件是为了让组件文件只导出组件（`react-refresh/only-export-components`），
 * 顺带让「选项表」可以被测试直接 import 而不必渲染页面。
 */
export const KIND_OPTIONS: readonly {
  readonly value: TaskKind
  readonly label: string
  readonly hint: string
}[] = [
  { value: TaskType.PERIODIC, label: "周期", hint: "cron 5 字段：分 时 日 月 周" },
  { value: TaskType.DELAY, label: "延时", hint: "入队后延时执行一次" },
  { value: TaskType.WAIT_RESULT, label: "等结果", hint: "触发后等待结果回写" }
]

export function kindLabel(kind: string): string {
  return KIND_OPTIONS.find(option => option.value === kind)?.label ?? kind
}
