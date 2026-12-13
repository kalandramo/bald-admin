import type { LanguageList, LanguageRecord } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  languageServiceCreateLanguage,
  languageServiceDeleteLanguage,
  languageServiceListLanguages,
  languageServiceUpdateLanguage
} from "@/api/generated/hooks/language-service"
import {
  LanguageServiceCreateLanguageResponse,
  LanguageServiceDeleteLanguageResponse,
  LanguageServiceUpdateLanguageResponse
} from "@/api/generated/zod/language-service.zod"
import { toLanguageList, toLanguageRecord } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 语言管理的数据层。
 *
 * URL、方法、类型来自 orval 生成的 hooks；列表先过生成的 zod 再映射（FR-8）。
 * 演示模式读本地数据，写操作由页面禁用。
 */
export const LANGUAGES_QUERY_KEY = ["languages"] as const

export interface LanguageDraft {
  /** 语言代码（如 zh-CN）：创建时必填，编辑时不可改 */
  readonly id: string
  readonly languageName: string
  readonly nativeName: string
  readonly isDefault: boolean
  readonly enabled: boolean
  readonly sortOrder: number
}

export function useLanguages() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...LANGUAGES_QUERY_KEY, source],
    queryFn: async (): Promise<LanguageList> => {
      if (source === "demo") {
        return toLanguageList(getDemoWorld().languages())
      }
      const wire = await languageServiceListLanguages()
      return toLanguageList(wire)
    }
  })
}

export function useCreateLanguage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: LanguageDraft): Promise<LanguageRecord> => {
      const wire = await languageServiceCreateLanguage({
        id: draft.id,
        language_name: draft.languageName,
        native_name: draft.nativeName,
        is_default: draft.isDefault,
        is_enabled: draft.enabled,
        sort_order: draft.sortOrder
      })
      const parsed = LanguageServiceCreateLanguageResponse.parse(wire)
      if (parsed.language === undefined) {
        throw new Error("接口返回与契约不符：创建语言未返回 language")
      }
      return toLanguageRecord(parsed.language)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LANGUAGES_QUERY_KEY })
  })
}

export function useUpdateLanguage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, draft }: { readonly id: string, readonly draft: LanguageDraft }): Promise<LanguageRecord> => {
      const wire = await languageServiceUpdateLanguage({ id }, {
        id,
        language_name: draft.languageName,
        native_name: draft.nativeName,
        is_default: draft.isDefault,
        // 契约用显式 set 位区分「设为 false」与「不改」：表单总是给出完整值，
        // 所以恒为 true，否则「取消默认」会被当成「不动」而静默失败。
        is_default_set: true,
        is_enabled: draft.enabled,
        is_enabled_set: true,
        sort_order: draft.sortOrder
      })
      const parsed = LanguageServiceUpdateLanguageResponse.parse(wire)
      if (parsed.language === undefined) {
        throw new Error("接口返回与契约不符：更新语言未返回 language")
      }
      return toLanguageRecord(parsed.language)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LANGUAGES_QUERY_KEY })
  })
}

/** 删除；契约的 deleted 回显语言代码（不是数量） */
export function useDeleteLanguage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      const wire = await languageServiceDeleteLanguage({ id })
      const parsed = LanguageServiceDeleteLanguageResponse.parse(wire)
      return parsed.deleted ?? id
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LANGUAGES_QUERY_KEY })
  })
}
