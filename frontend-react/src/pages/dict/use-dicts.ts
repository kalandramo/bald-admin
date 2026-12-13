import type { DictEntryList, DictEntryRecord, DictTypeList, DictTypeRecord } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  dictEntryServiceCreateDictEntry,
  dictEntryServiceDeleteDictEntry,
  dictEntryServiceListDictEntries,
  dictEntryServiceUpdateDictEntry
} from "@/api/generated/hooks/dict-entry-service"
import {
  dictTypeServiceCreateDictType,
  dictTypeServiceDeleteDictType,
  dictTypeServiceListDictTypes,
  dictTypeServiceUpdateDictType
} from "@/api/generated/hooks/dict-type-service"
import {
  DictEntryServiceCreateDictEntryResponse,
  DictEntryServiceDeleteDictEntryResponse,
  DictEntryServiceUpdateDictEntryResponse
} from "@/api/generated/zod/dict-entry-service.zod"
import {
  DictTypeServiceCreateDictTypeResponse,
  DictTypeServiceDeleteDictTypeResponse,
  DictTypeServiceUpdateDictTypeResponse
} from "@/api/generated/zod/dict-type-service.zod"
import { toDictEntry, toDictEntryList, toDictType, toDictTypeList } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 字典管理的数据层（主从：类型 → 条目）。
 *
 * URL/方法/类型全部来自 orval 生成的 hooks，响应先过生成的 zod 再映射（FR-8）。
 * 演示模式读本地数据，写操作由页面禁用。
 *
 * 主从的两个后端语义在这里显式承接：
 *   - 条目列表带 `type_code` 参数（非空 = 该类型下条目，后端走 Cache-Aside）；
 *     页面选中某类型时**必须**真的传它，否则退化成「全量直连」，既错过缓存也
 *     让「某类型下有几条」这类口径失真。
 *   - 删除类型是**级联删条目**的（biz 层显式实现），所以删完要同时失效条目缓存，
 *     否则界面上会留下属于已删类型的幽灵条目。
 */
export const DICT_TYPES_QUERY_KEY = ["dict-types"] as const
export const DICT_ENTRIES_QUERY_KEY = ["dict-entries"] as const

export interface DictTypeDraft {
  /** 类型编码（如 gender）：创建时必填且不可改（它是业务主键） */
  readonly id: string
  readonly typeName: string
  readonly enabled: boolean
  readonly sortOrder: number
  readonly remark: string
}

export interface DictEntryDraft {
  /** 条目值：创建时必填且不可改（业务键是 typeCode:value） */
  readonly value: string
  readonly label: string
  /** 空串表示不设数值（提交时按「清空」处理，与后端 numeric_set 语义对齐） */
  readonly numericText: string
  readonly sortOrder: number
  readonly enabled: boolean
  readonly remark: string
}

// ---- 字典类型 ----

export function useDictTypes() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...DICT_TYPES_QUERY_KEY, source],
    queryFn: async (): Promise<DictTypeList> => {
      if (source === "demo") {
        return toDictTypeList(getDemoWorld().dictTypes())
      }
      const wire = await dictTypeServiceListDictTypes()
      return toDictTypeList(wire)
    }
  })
}

export function useCreateDictType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: DictTypeDraft): Promise<DictTypeRecord> => {
      const wire = await dictTypeServiceCreateDictType({
        id: draft.id,
        type_name: draft.typeName,
        sort_order: draft.sortOrder,
        remark: draft.remark
      })
      const parsed = DictTypeServiceCreateDictTypeResponse.parse(wire)
      if (parsed.dict_type === undefined) {
        throw new Error("接口返回与契约不符：创建字典类型未返回 dict_type")
      }
      return toDictType(parsed.dict_type)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DICT_TYPES_QUERY_KEY })
  })
}

export function useUpdateDictType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, draft }: { readonly id: string, readonly draft: DictTypeDraft }): Promise<DictTypeRecord> => {
      const wire = await dictTypeServiceUpdateDictType({ id }, {
        type_name: draft.typeName,
        sort_order: draft.sortOrder,
        // 契约用显式 set 位区分「设为 false」与「不改」：表单总是给出完整值，
        // 所以恒为 true，否则「停用」会被当成「不动」而静默失败。
        sort_order_set: true,
        enabled: draft.enabled,
        enabled_set: true,
        remark: draft.remark
      })
      const parsed = DictTypeServiceUpdateDictTypeResponse.parse(wire)
      if (parsed.dict_type === undefined) {
        throw new Error("接口返回与契约不符：更新字典类型未返回 dict_type")
      }
      return toDictType(parsed.dict_type)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DICT_TYPES_QUERY_KEY })
  })
}

/** 删除类型（**级联删该类型下全部条目**，契约的 deleted 回显类型编码） */
export function useDeleteDictType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      const wire = await dictTypeServiceDeleteDictType({ id })
      const parsed = DictTypeServiceDeleteDictTypeResponse.parse(wire)
      return parsed.deleted ?? id
    },
    onSuccess: async (id) => {
      // 条目被级联删掉了：不失效的话，界面上会留着属于已删类型的条目。
      await queryClient.invalidateQueries({ queryKey: DICT_ENTRIES_QUERY_KEY })
      await queryClient.invalidateQueries({ queryKey: DICT_TYPES_QUERY_KEY })
      void id
    }
  })
}

// ---- 字典项 ----

export function useDictEntries(typeCode: string) {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...DICT_ENTRIES_QUERY_KEY, source, typeCode],
    // 没有选中类型时不发请求：主从布局里右栏是「某类型下的条目」，
    // 无类型时的「全量直连」在这个页面没有消费者（那是给别的域聚合用的）。
    enabled: typeCode !== "",
    queryFn: async (): Promise<DictEntryList> => {
      if (source === "demo") {
        return toDictEntryList(getDemoWorld().dictEntries(typeCode))
      }
      const wire = await dictEntryServiceListDictEntries({ type_code: typeCode })
      return toDictEntryList(wire)
    }
  })
}

export function useCreateDictEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ typeCode, draft }: { readonly typeCode: string, readonly draft: DictEntryDraft }): Promise<DictEntryRecord> => {
      const wire = await dictEntryServiceCreateDictEntry({
        type_code: typeCode,
        value: draft.value,
        label: draft.label,
        // 后端以 optional int32 接：未设置 = 不写数值
        numeric: draft.numericText.trim() === ""
          ? undefined
          : Number(draft.numericText),
        sort_order: draft.sortOrder,
        remark: draft.remark
      })
      const parsed = DictEntryServiceCreateDictEntryResponse.parse(wire)
      if (parsed.dict_entry === undefined) {
        throw new Error("接口返回与契约不符：创建字典项未返回 dict_entry")
      }
      return toDictEntry(parsed.dict_entry)
    },
    onSuccess: (_data, { typeCode }) => queryClient.invalidateQueries({
      queryKey: [...DICT_ENTRIES_QUERY_KEY, typeCode]
    })
  })
}

export function useUpdateDictEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, draft }: { readonly id: string, readonly draft: DictEntryDraft }): Promise<DictEntryRecord> => {
      const trimmed = draft.numericText.trim()
      const wire = await dictEntryServiceUpdateDictEntry({ id }, {
        label: draft.label,
        // numeric 的三态只有两种对表单可见：给了数就是那个数，空就是清空。
        // 「不改」不存在——表单总是提交完整值，所以 set 位恒为 true；
        // 否则「把数值清空」会被后端当成「不动」而静默失败。
        numeric: trimmed === ""
          ? undefined
          : Number(trimmed),
        numeric_set: true,
        sort_order: draft.sortOrder,
        sort_order_set: true,
        enabled: draft.enabled,
        enabled_set: true,
        remark: draft.remark
      })
      const parsed = DictEntryServiceUpdateDictEntryResponse.parse(wire)
      if (parsed.dict_entry === undefined) {
        throw new Error("接口返回与契约不符：更新字典项未返回 dict_entry")
      }
      return toDictEntry(parsed.dict_entry)
    },
    onSuccess: data => queryClient.invalidateQueries({
      queryKey: [...DICT_ENTRIES_QUERY_KEY, data.typeCode]
    })
  })
}

/** 删除条目（契约的 deleted 回显条目 id） */
export function useDeleteDictEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }: { readonly id: string, readonly typeCode: string }): Promise<string> => {
      const wire = await dictEntryServiceDeleteDictEntry({ id })
      const parsed = DictEntryServiceDeleteDictEntryResponse.parse(wire)
      return parsed.deleted ?? id
    },
    onSuccess: (_data, { typeCode }) => queryClient.invalidateQueries({
      queryKey: [...DICT_ENTRIES_QUERY_KEY, typeCode]
    })
  })
}
