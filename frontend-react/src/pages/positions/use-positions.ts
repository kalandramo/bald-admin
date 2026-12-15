import type { UpdatePositionRequestType } from "@/api/generated/model"
import type { PositionKind, PositionList, PositionRecord } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  positionServiceCreatePosition,
  positionServiceDeletePosition,
  positionServiceListPositions,
  positionServiceUpdatePosition
} from "@/api/generated/hooks/position-service"
import {
  PositionServiceCreatePositionResponse,
  PositionServiceDeletePositionResponse,
  PositionServiceUpdatePositionResponse
} from "@/api/generated/zod/position-service.zod"
import { toPositionList, toPositionRecord, toPositionStatusWire, toPositionTypeWire } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 职位的数据层。契约面（实测确认）：
 *
 *   - 平表，但带两个引用：`org_unit_id`（所属组织 **code**）与
 *     `reports_to_position_id`（上级职位 **code**），响应回填 `*_name`；
 *   - 创建时校验组织单元存在（不存在 → 400 `org/invalid_request`）；
 *   - 更新用 `*_set` 位表达「改成 0 / false」：`headcount` / `sort_order` / `level` /
 *     `is_key_position` 四个字段**必须带 set 位**，否则 0 不生效、`is_key_position`
 *     完全改不了（2026-12-15 修的真缺陷）；
 *   - 删除**没有约束**：别的职位若汇报给它，会留下悬挂引用（页面据此提示）。
 */
export const POSITIONS_QUERY_KEY = ["positions"] as const

export interface PositionDraft {
  readonly code: string
  readonly name: string
  readonly kind: PositionKind
  readonly enabled: boolean
  readonly headcount: number
  readonly sortOrder: number
  readonly level: number
  readonly isKeyPosition: boolean
  /** 所属组织 code；空 = 未分配 */
  readonly orgUnitCode: string
  /** 上级职位 code；空 = 不改（更新时）或无上级（创建时） */
  readonly reportsToCode: string
  readonly jobFamily: string
  readonly jobGrade: string
  readonly remark: string
  readonly description: string
}

function isDemo(): boolean {
  return useAppStore.getState().source === "demo"
}

export function usePositions() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...POSITIONS_QUERY_KEY, source],
    queryFn: async (): Promise<PositionList> => {
      if (source === "demo") {
        return toPositionList(getDemoWorld().positions())
      }
      const wire = await positionServiceListPositions()
      return toPositionList(wire)
    }
  })
}

function invalidate(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: POSITIONS_QUERY_KEY })
}

export function useCreatePosition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: PositionDraft): Promise<PositionRecord> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const wire = await positionServiceCreatePosition({
        code: draft.code,
        name: draft.name,
        type: toPositionTypeWire(draft.kind),
        status: toPositionStatusWire(draft.enabled),
        headcount: draft.headcount,
        sort_order: draft.sortOrder,
        level: draft.level,
        is_key_position: draft.isKeyPosition,
        org_unit_id: draft.orgUnitCode,
        reports_to_position_id: draft.reportsToCode,
        job_family: draft.jobFamily,
        job_grade: draft.jobGrade,
        remark: draft.remark,
        description: draft.description
      })
      const parsed = PositionServiceCreatePositionResponse.parse(wire)
      return toPositionRecord(parsed.position ?? {})
    },
    onSuccess: () => invalidate(queryClient)
  })
}

export function useUpdatePosition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { readonly code: string, readonly draft: PositionDraft }): Promise<PositionRecord> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const { code, draft } = input
      const wire = await positionServiceUpdatePosition({ code }, {
        name: draft.name,
        // 生成物按请求各生成一份枚举名义（值相同），值本身仍来自生成常量。
        type: toPositionTypeWire(draft.kind) as UpdatePositionRequestType,
        status: toPositionStatusWire(draft.enabled),
        // 四个 set 位都带上：不带的话 0/false 不生效（后端用 set 位判断）。
        // 这样「把编制改成 0」「取消关键岗位」才真的落库。
        headcount: draft.headcount,
        headcount_set: true,
        sort_order: draft.sortOrder,
        sort_order_set: true,
        level: draft.level,
        level_set: true,
        is_key_position: draft.isKeyPosition,
        is_key_position_set: true,
        org_unit_id: draft.orgUnitCode,
        // 空 = 不改上级（后端语义）；要清空上级本接口做不到
        reports_to_position_id: draft.reportsToCode,
        job_family: draft.jobFamily,
        job_grade: draft.jobGrade,
        remark: draft.remark,
        description: draft.description
      })
      const parsed = PositionServiceUpdatePositionResponse.parse(wire)
      return toPositionRecord(parsed.position ?? {})
    },
    onSuccess: () => invalidate(queryClient)
  })
}

/**
 * 删除。契约里**没有约束**（不像组织单元会拒绝有子节点），所以别的职位若
 * `reports_to_position_id` 指向它，会留下悬挂引用——页面在确认框里说明这一点，
 * 而不是悄悄删掉。
 */
export function useDeletePosition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (code: string): Promise<string> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const wire = await positionServiceDeletePosition({ code })
      const parsed = PositionServiceDeletePositionResponse.parse(wire)
      return parsed.deleted ?? code
    },
    onSuccess: () => invalidate(queryClient)
  })
}

/**
 * 有多少职位汇报给 `code`（用于删除前的悬挂引用提示，纯前端统计）。
 *
 * 入参刻意只要 `reportsToCode`：调用方给整个 PositionRecord 也行，但判据可以只造
 * 这一列——函数真的只需要它。
 */
export function countReportsTo(
  items: readonly { readonly reportsToCode: string }[],
  code: string
): number {
  return items.filter(item => item.reportsToCode === code).length
}
