import type { LanguageDraft } from "./use-languages"
import type { LanguageRecord } from "@/shared/api/domain"
import { Plus, RefreshCw, Search } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { useCreateLanguage, useDeleteLanguage, useLanguages, useUpdateLanguage } from "./use-languages"

/**
 * 语言管理页。
 *
 * 契约事实（来自 backend openapi.yaml）：
 *   - GET /v1/language 支持 `enabled_only`，列表按 sort_order 升序；
 *   - id 即语言代码（zh-CN），是业务主键，创建后不可改；
 *   - PUT 用 is_default_set / is_enabled_set 两个显式位区分「设为 false」与
 *     「不改」——表单因此必须恒发 set 位，否则「取消默认」会静默失败；
 *   - 后端没有「默认语言唯一」约束，页面只如实展示，不替它编造规则。
 */
export function LanguagesPage() {
  const source = useSource()
  const list = useLanguages()
  const [keyword, setKeyword] = useState("")
  const [enabledOnly, setEnabledOnly] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<LanguageRecord | null>(null)
  const [deleting, setDeleting] = useState<LanguageRecord | null>(null)

  useEffect(() => {
    document.title = "语言 · bald-admin"
  }, [])

  const writable = source === "live"

  // items 在 useMemo 内取：写成外层常量会让依赖每次渲染都变，等于白算
  const filtered = useMemo(() => {
    const items = list.data?.items ?? []
    const needle = keyword.trim().toLowerCase()
    return items.filter((item) => {
      if (enabledOnly && !item.enabled) {
        return false
      }
      if (needle === "") {
        return true
      }
      return item.id.toLowerCase().includes(needle)
        || item.languageName.toLowerCase().includes(needle)
        || item.nativeName.toLowerCase().includes(needle)
    })
  }, [list.data, keyword, enabledOnly])

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">语言管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按语言代码、名称或本地名筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：代码 / 名称 / 本地名"
              className="h-9 w-full min-w-0 max-w-64 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-ink-2">
            <input
              type="checkbox"
              checked={enabledOnly}
              onChange={event => setEnabledOnly(event.target.checked)}
              className="size-4 accent-amber"
            />
            只看启用
          </label>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:gap-3">
            <span className="num whitespace-nowrap text-xs text-ink-3">
              共
              {" "}
              {formatInt(list.data?.total ?? 0)}
              {" 条"}
              {keyword.trim() !== "" && ` · 匹配 ${formatInt(filtered.length)}`}
              {source === "demo" && "（演示数据）"}
            </span>
            <IconButton aria-label="刷新" onClick={() => void list.refetch()} disabled={list.isFetching}>
              <RefreshCw className={`size-4 ${list.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
            </IconButton>
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 shrink-0 whitespace-nowrap"
              onClick={() => setCreating(true)}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建语言
            </Button>
          </div>
        </div>

        {!writable && (
          <p className="border border-line bg-surface px-5 py-2 text-xs text-ink-3 [text-wrap:pretty]">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑与删除。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {list.status === "pending" && <LoadingState label="正在读取语言" />}
        {list.status === "error" && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.status === "success" && (
          filtered.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === "" && !enabledOnly
                    ? "还没有语言条目"
                    : "没有符合条件的语言"}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[44rem] border-collapse text-sm">
                  <caption className="sr-only">语言列表（按排序号升序）</caption>
                  <thead className="sticky top-0">
                    <tr className="text-left">
                      <Th>代码</Th>
                      <Th>名称</Th>
                      <Th>本地名</Th>
                      <Th className="w-16">默认</Th>
                      <Th className="w-16">状态</Th>
                      <Th className="w-16">排序</Th>
                      <Th>更新时间</Th>
                      <Th>
                        <span className="sr-only">操作</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(item => (
                      <tr
                        key={item.id}
                        className={`border-t border-line/70 transition-colors duration-150 hover:bg-raised ${item.enabled
                          ? ""
                          : "opacity-60"}`}
                      >
                        <Td className="num whitespace-nowrap">{item.id}</Td>
                        {/* 名称类不折行：中文可逐字断行，窄视口下会把「中文（简体）」
                            挤成三行；让表格横向滚动比把词断开更可读 */}
                        <Td className="whitespace-nowrap">{item.languageName}</Td>
                        <Td className="whitespace-nowrap">
                          {item.nativeName === ""
                            ? "—"
                            : item.nativeName}
                        </Td>
                        <Td>
                          {item.isDefault
                            // 徽标写全「默认语言」：表头也叫「默认」，同名的两处会让
                            // 读屏与测试都分不清是列名还是值
                            ? <span className="whitespace-nowrap border border-amber px-1.5 py-0.5 text-xs text-amber">默认语言</span>
                            : <span className="text-ink-3">—</span>}
                        </Td>
                        <Td>
                          <span className={item.enabled
                            ? "text-ink-2"
                            : "text-ink-3"}
                          >
                            {item.enabled
                              ? "启用"
                              : "停用"}
                          </span>
                        </Td>
                        <Td className="num">{item.sortOrder}</Td>
                        <Td className="num whitespace-nowrap">
                          {item.updatedAt !== null
                            ? formatDateTime(item.updatedAt)
                            : "—"}
                        </Td>
                        <Td>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              onClick={() => setEditing(item)}
                              disabled={!writable}
                              className="text-amber underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline disabled:text-ink-3 disabled:no-underline"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(item)}
                              disabled={!writable}
                              className="text-ink-2 underline-offset-4 transition-colors duration-150 hover:text-alert hover:underline disabled:text-ink-3 disabled:no-underline"
                            >
                              删除
                            </button>
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {creating && <LanguageFormDialog mode="create" onClose={() => setCreating(false)} />}
      {editing !== null && (
        <LanguageFormDialog mode="edit" initial={editing} onClose={() => setEditing(null)} />
      )}
      {deleting !== null && <DeleteDialog item={deleting} onClose={() => setDeleting(null)} />}
    </div>
  )
}

type FormMode = "create" | "edit"

interface LanguageFormDialogProps {
  readonly mode: FormMode
  readonly initial?: LanguageRecord
  readonly onClose: () => void
}

function LanguageFormDialog({ mode, initial, onClose }: LanguageFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateLanguage()
  const update = useUpdateLanguage()
  const mutation = mode === "create"
    ? create
    : update

  const [id, setId] = useState(initial?.id ?? "")
  const [languageName, setLanguageName] = useState(initial?.languageName ?? "")
  const [nativeName, setNativeName] = useState(initial?.nativeName ?? "")
  const [isDefault, setIsDefault] = useState(initial?.isDefault ?? false)
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const idError = mode === "create" && id.trim() === ""
    ? "语言代码必填（如 zh-CN）"
    : null
  const nameError = languageName.trim() === ""
    ? "名称必填"
    : null
  const sortValue = Number(sortOrder.trim() === ""
    ? Number.NaN
    : sortOrder)
  const sortError = Number.isInteger(sortValue)
    ? null
    : "排序号必须是整数"
  const invalid = idError !== null || nameError !== null || sortError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const draft: LanguageDraft = {
      id: id.trim(),
      languageName: languageName.trim(),
      nativeName: nativeName.trim(),
      isDefault,
      enabled,
      sortOrder: sortValue
    }
    if (mode === "create") {
      create.mutate(draft, { onSuccess: onClose })
    } else {
      update.mutate({ id: initial?.id ?? draft.id, draft }, { onSuccess: onClose })
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${formId}-title`}
      className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">
          {mode === "create"
            ? "新建语言"
            : `编辑语言 · ${initial?.id ?? ""}`}
        </h2>

        <TextField
          label="语言代码（如 zh-CN）"
          value={id}
          onChange={setId}
          autoFocus={mode === "create"}
          error={touched
            ? idError
            : null}
        />
        {mode === "edit" && <p className="-mt-2 text-xs text-ink-3">语言代码是业务主键，创建后不可改。</p>}

        <TextField
          label="名称（如 中文（简体））"
          value={languageName}
          onChange={setLanguageName}
          autoFocus={mode === "edit"}
          error={touched
            ? nameError
            : null}
        />

        <TextField label="本地名（如 简体中文）" value={nativeName} onChange={setNativeName} />

        <TextField
          label="排序号（升序）"
          value={sortOrder}
          onChange={setSortOrder}
          error={touched
            ? sortError
            : null}
        />

        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={event => setIsDefault(event.target.checked)}
              className="size-4 accent-amber"
            />
            默认语言
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={event => setEnabled(event.target.checked)}
              className="size-4 accent-amber"
            />
            启用
          </label>
        </div>

        <p className="text-xs text-ink-3">
          后端未约束「默认语言唯一」：可以为多条勾选默认，列表会如实展示。
        </p>

        {mutation.error !== null && (
          <p role="alert" className="text-sm text-alert">{mutation.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>取消</Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending
              ? "保存中"
              : "保存"}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

interface DeleteDialogProps {
  readonly item: LanguageRecord
  readonly onClose: () => void
}

function DeleteDialog({ item, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteLanguage()
  const titleId = useId()

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="w-full max-w-sm border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">删除语言</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="text-ink">{item.languageName}</span>
          （
          {item.id}
          ）？该操作不可撤销。
        </p>
        {item.isDefault && (
          <p role="alert" className="text-sm text-alert">
            这是当前标记为默认的语言；后端不会自动改选其它语言作为默认。
          </p>
        )}

        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate(item.id, { onSuccess: onClose })}
            disabled={remove.isPending}
            className="bg-alert text-ground hover:bg-ink"
          >
            {remove.isPending
              ? "删除中"
              : "删除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}

function Th({ children, className = "" }: { readonly children: React.ReactNode, readonly className?: string }) {
  return (
    <th scope="col" className={`border-b border-line-strong bg-surface px-4 py-2.5 text-left font-display text-xs font-semibold text-ink-2 ${className ?? ""}`}>
      {children}
    </th>
  )
}

function Td({ children, className = "" }: { readonly children: React.ReactNode, readonly className?: string }) {
  return <td className={`px-4 py-2 text-ink-2 ${className ?? ""}`}>{children}</td>
}
