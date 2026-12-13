import type { ReactNode } from "react"
import type { DictEntryDraft, DictTypeDraft } from "./use-dicts"
import type { DictEntryList, DictEntryRecord, DictTypeList, DictTypeRecord } from "@/shared/api/domain"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Check, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import {
  useCreateDictEntry,
  useCreateDictType,
  useDeleteDictEntry,
  useDeleteDictType,
  useDictEntries,
  useDictTypes,
  useUpdateDictEntry,
  useUpdateDictType
} from "./use-dicts"

/**
 * 字典管理页（主从：类型 → 条目）。
 *
 * 契约事实（来自后端 openapi.yaml 与 dict biz）：
 *   - `GET /v1/dict_type` 无查询参数，全量返回，按 sort_order 升序；
 *   - `GET /v1/dict_entry?type_code=x`：**非空 = 该类型下的条目**（后端走
 *     Cache-Aside），空 = 跨类型全量直连。本页只消费前者；
 *   - 类型与条目的 id 都是**业务键**（`gender` / `gender:male`），创建后不可改；
 *   - 删除类型会**级联删除该类型下的全部条目**；
 *   - 更新用空串表示「不修改」、用 `*_set` 位表达「把布尔/数值设为 false/0」。
 *
 * 选中的类型进 URL（`?type=gender`）：刷新、分享、后退都能复现同一个视图。
 */
export function DictPage() {
  const source = useSource()
  const search = useSearch({ from: "/app/dicts" })
  // useNavigate 的 from 要完整 path；useSearch 的 from 要路由 id——TanStack 两处口径不同
  const navigate = useNavigate({ from: "/dicts" })
  const types = useDictTypes()
  const selected = search.type ?? ""
  const entries = useDictEntries(selected)

  const [typeKeyword, setTypeKeyword] = useState("")
  const [creatingType, setCreatingType] = useState(false)
  const [editingType, setEditingType] = useState<DictTypeRecord | null>(null)
  const [deletingType, setDeletingType] = useState<DictTypeRecord | null>(null)

  useEffect(() => {
    document.title = "字典 · bald-admin"
  }, [])

  // 类型列表首次到达而 URL 没有选中项时，自动选第一条——避免「左有右空」的空转态。
  // navigate 直接写在 effect 里（不引用外部 selectType），依赖面就只有 selected 与
  // 数据本身，不用 disable 注释。
  useEffect(() => {
    if (selected !== "" || types.data === undefined) {
      return
    }
    const first = types.data.items[0]
    if (first !== undefined) {
      void navigate({
        to: "/dicts",
        search: previous => ({
          ...previous,
          type: first.id
        })
      })
    }
  }, [selected, types.data, navigate])

  const writable = source === "live"
  const typeRows = useMemo(() => filterTypes(types.data, typeKeyword), [types.data, typeKeyword])
  const activeType = useMemo(
    () => (types.data?.items ?? []).find(item => item.id === selected) ?? null,
    [types.data, selected]
  )

  function selectType(id: string): void {
    // 显式写 to：不依赖 useNavigate 的 from 做隐式解析——选中项进 URL 是这一页
    // 的唯一状态载体（刷新/分享/后退都要复现同一视图），这个目标路由值得写明。
    void navigate({
      to: "/dicts",
      search: previous => ({
        ...previous,
        type: id
      })
    })
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <div className="panel px-5 py-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-4">
          <h1 className="font-display text-lg font-semibold">字典管理</h1>
          <p className="num text-xs text-ink-3">
            类型
            {" "}
            {formatInt(types.data?.total ?? 0)}
            {" 组"}
            {activeType !== null && (
              <>
                {" · 当前 "}
                <span className="text-ink-2">
                  {activeType.typeName === ""
                    ? activeType.id
                    : activeType.typeName}
                </span>
                {" "}
                {formatInt(entries.data?.total ?? 0)}
                {" 条"}
              </>
            )}
          </p>
        </div>
        {!writable && (
          <p className="mt-1 text-xs text-ink-3">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑与删除。
          </p>
        )}
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(200px,260px)_minmax(0,1fr)] gap-3 max-lg:grid-cols-1 max-lg:grid-rows-[auto_minmax(0,1fr)]">
        <TypesPanel
          list={types}
          rows={typeRows}
          keyword={typeKeyword}
          onKeyword={setTypeKeyword}
          selected={selected}
          writable={writable}
          onSelect={selectType}
          onCreate={() => setCreatingType(true)}
          onEdit={setEditingType}
          onDelete={setDeletingType}
        />
        <EntriesPanel
          typeCode={selected}
          activeType={activeType}
          list={entries}
          writable={writable}
        />
      </div>

      {creatingType && (
        <TypeFormDialog mode="create" onClose={() => setCreatingType(false)} />
      )}
      {editingType !== null && (
        <TypeFormDialog mode="edit" initial={editingType} onClose={() => setEditingType(null)} />
      )}
      {deletingType !== null && (
        <DeleteTypeDialog
          type={deletingType}
          entryCount={deletingType.id === selected
            ? entries.data?.total ?? 0
            : 0}
          onClose={() => setDeletingType(null)}
        />
      )}
    </div>
  )
}

// ---- 左栏：类型 ----

interface TypesPanelProps {
  readonly list: ReturnType<typeof useDictTypes>
  readonly rows: readonly DictTypeRecord[]
  readonly keyword: string
  readonly onKeyword: (value: string) => void
  readonly selected: string
  readonly writable: boolean
  readonly onSelect: (id: string) => void
  readonly onCreate: () => void
  readonly onEdit: (type: DictTypeRecord) => void
  readonly onDelete: (type: DictTypeRecord) => void
}

function TypesPanel({
  list,
  rows,
  keyword,
  onKeyword,
  selected,
  writable,
  onSelect,
  onCreate,
  onEdit,
  onDelete
}: TypesPanelProps) {
  return (
    <section aria-label="字典类型" className="panel min-h-0">
      <div className="flex flex-col gap-2 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="sr-only">按类型名称或编码筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              value={keyword}
              onChange={event => onKeyword(event.target.value)}
              placeholder="筛选类型"
              className="h-8 min-w-0 w-full border border-line-strong bg-ground px-2 text-sm text-ink placeholder:text-ink-3 focus:border-amber focus:outline-none"
            />
          </label>
          <Button
            variant={writable
              ? "primary"
              : "ghost"}
            className="h-8 shrink-0 whitespace-nowrap px-2 text-xs"
            onClick={onCreate}
            disabled={!writable}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            新建
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto border-t border-line">
        {list.status === "pending" && <LoadingState label="正在读取字典类型" />}
        {list.status === "error" && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.status === "success" && (
          rows.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "还没有字典类型"
                    : `没有匹配「${keyword.trim()}」的类型`}
                </EmptyState>
              )
            : (
                <ul className="divide-y divide-line">
                  {rows.map(item => (
                    <li key={item.id}>
                      <TypeRow
                        item={item}
                        active={item.id === selected}
                        writable={writable}
                        onSelect={() => onSelect(item.id)}
                        onEdit={() => onEdit(item)}
                        onDelete={() => onDelete(item)}
                      />
                    </li>
                  ))}
                </ul>
              )
        )}
      </div>
    </section>
  )
}

interface TypeRowProps {
  readonly item: DictTypeRecord
  readonly active: boolean
  readonly writable: boolean
  readonly onSelect: () => void
  readonly onEdit: () => void
  readonly onDelete: () => void
}

function TypeRow({ item, active, writable, onSelect, onEdit, onDelete }: TypeRowProps) {
  return (
    <div className={`group flex items-center gap-2 px-3 py-2 transition-colors duration-200 ease-out-quart ${active ? "bg-raised" : "hover:bg-raised/60"}`}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active
          ? "true"
          : undefined}
        className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm text-ink">
            {item.typeName === ""
              ? item.id
              : item.typeName}
          </span>
          {!item.enabled && (
            <span className="shrink-0 border border-line-strong px-1 py-px text-[10px] text-ink-3">停用</span>
          )}
        </span>
        <span className="num truncate text-xs text-ink-3">
          {item.id}
          {" · 排序 "}
          {formatInt(item.sortOrder)}
        </span>
      </button>
      <div className={`flex shrink-0 items-center gap-0.5 ${active ? "" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"}`}>
        <IconButton
          aria-label={`编辑类型 ${item.id}`}
          onClick={onEdit}
          disabled={!writable}
          className="size-7"
        >
          <Pencil className="size-3.5" aria-hidden="true" />
        </IconButton>
        <IconButton
          aria-label={`删除类型 ${item.id}`}
          onClick={onDelete}
          disabled={!writable}
          className="size-7"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  )
}

// ---- 右栏：条目 ----

interface EntriesPanelProps {
  readonly typeCode: string
  readonly activeType: DictTypeRecord | null
  readonly list: ReturnType<typeof useDictEntries>
  readonly writable: boolean
}

function EntriesPanel({ typeCode, activeType, list, writable }: EntriesPanelProps) {
  const [keyword, setKeyword] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<DictEntryRecord | null>(null)
  const [deleting, setDeleting] = useState<DictEntryRecord | null>(null)

  const rows = useMemo(() => filterEntries(list.data?.items ?? [], keyword), [list.data, keyword])

  if (typeCode === "") {
    return (
      <section aria-label="字典项" className="panel min-h-0">
        <EmptyState>从左侧选择一个字典类型，查看并维护它的条目。</EmptyState>
      </section>
    )
  }

  return (
    <section aria-label="字典项" className="panel min-h-0">
      <div className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按值、标签或备注筛选条目</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选条目"
              className="h-8 w-full min-w-0 border border-line-strong bg-ground px-2 text-sm text-ink placeholder:text-ink-3 focus:border-amber focus:outline-none sm:w-56"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="num whitespace-nowrap text-xs text-ink-3">
            共
            {" "}
            {formatInt(list.data?.total ?? 0)}
            {" 条"}
            {keyword.trim() !== "" && ` · 显示 ${formatInt(rows.length)}`}
          </span>
          <IconButton
            aria-label="重新读取条目"
            onClick={() => void list.refetch()}
            className="h-8 w-8"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </IconButton>
          <Button
            variant={writable
              ? "primary"
              : "ghost"}
            className="h-8 whitespace-nowrap px-3 text-xs"
            onClick={() => setCreating(true)}
            disabled={!writable || activeType === null}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            新建条目
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto border-t border-line">
        {list.status === "pending" && <LoadingState label="正在读取字典项" />}
        {list.status === "error" && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.status === "success" && (
          rows.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "该类型下还没有条目"
                    : `没有匹配「${keyword.trim()}」的条目`}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <caption className="sr-only">
                    字典项（按排序号升序）
                  </caption>
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <Th>值</Th>
                      <Th>标签</Th>
                      <Th className="num">数值</Th>
                      <Th className="num">排序</Th>
                      <Th>启用</Th>
                      <Th>备注</Th>
                      <Th className="num">更新时间</Th>
                      <Th className="w-px text-right">操作</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(item => (
                      <tr key={item.id} className="border-b border-line last:border-0 hover:bg-raised/40">
                        <Td className="num whitespace-nowrap font-mono text-xs">{item.value}</Td>
                        <Td className="whitespace-nowrap">
                          {item.label === ""
                            ? "—"
                            : item.label}
                        </Td>
                        {/* 未设置与 0 是两种意思：空显示「—」，真值 0 显示 0 */}
                        <Td className="num whitespace-nowrap">
                          {item.numeric === null
                            ? <span className="text-ink-3">—</span>
                            : formatInt(item.numeric)}
                        </Td>
                        <Td className="num whitespace-nowrap">{formatInt(item.sortOrder)}</Td>
                        <Td className="whitespace-nowrap">
                          {item.enabled
                            ? (
                                <span className="flex items-center gap-1 text-xs text-ink-2">
                                  <Check className="size-3.5 text-amber" aria-hidden="true" />
                                  启用
                                </span>
                              )
                            : <span className="border border-line-strong px-1 py-px text-[10px] text-ink-3">停用</span>}
                        </Td>
                        <Td className="max-w-48 truncate text-ink-2">
                          {item.remark === ""
                            ? "—"
                            : item.remark}
                        </Td>
                        <Td className="num whitespace-nowrap text-xs text-ink-3">
                          {item.updatedAt !== null
                            ? formatDateTime(item.updatedAt)
                            : "—"}
                        </Td>
                        <Td className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton
                              aria-label={`编辑条目 ${item.value}`}
                              onClick={() => setEditing(item)}
                              disabled={!writable}
                              className="size-7"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              aria-label={`删除条目 ${item.value}`}
                              onClick={() => setDeleting(item)}
                              disabled={!writable}
                              className="size-7"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </IconButton>
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {creating && activeType !== null && (
        <EntryFormDialog
          mode="create"
          typeCode={activeType.id}
          typeName={activeType.typeName}
          onClose={() => setCreating(false)}
        />
      )}
      {editing !== null && (
        <EntryFormDialog
          mode="edit"
          typeCode={editing.typeCode}
          typeName={activeType?.typeName ?? ""}
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting !== null && (
        <DeleteEntryDialog entry={deleting} onClose={() => setDeleting(null)} />
      )}
    </section>
  )
}

// ---- 表单对话框：类型 ----

interface TypeFormDialogProps {
  readonly mode: "create" | "edit"
  readonly initial?: DictTypeRecord
  readonly onClose: () => void
}

function TypeFormDialog({ mode, initial, onClose }: TypeFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateDictType()
  const update = useUpdateDictType()
  const mutation = mode === "create"
    ? create
    : update

  const [id, setId] = useState(initial?.id ?? "")
  const [typeName, setTypeName] = useState(initial?.typeName ?? "")
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const idError = mode === "create" && id.trim() === ""
    ? "编码必填（业务主键，如 gender）"
    : null
  const nameError = typeName.trim() === ""
    ? "类型名称必填"
    : null
  const orderValue = Number(sortOrder.trim() === ""
    ? Number.NaN
    : sortOrder)
  const orderError = Number.isInteger(orderValue)
    ? null
    : "排序号必须是整数"
  const invalid = idError !== null || nameError !== null || orderError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const draft: DictTypeDraft = {
      id: id.trim(),
      typeName: typeName.trim(),
      enabled,
      sortOrder: orderValue,
      remark: remark.trim()
    }
    const done = { onSuccess: onClose }
    if (mode === "create") {
      create.mutate(draft, done)
    } else {
      update.mutate({
        id: id.trim(),
        draft
      }, done)
    }
  }

  const title = mode === "create"
    ? "新建字典类型"
    : "编辑字典类型"

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${formId}-title`}
      className="w-full max-w-lg border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        className="flex flex-col gap-4 p-6"
      >
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">{title}</h2>

        <TextField
          label="类型编码"
          value={id}
          onChange={setId}
          error={touched
            ? idError
            : null}
          autoFocus={mode === "create"}
        />
        {mode === "create" && (
          <p className="-mt-2 text-xs text-ink-3">编码是业务主键（如 gender），创建后不可修改。</p>
        )}

        <TextField
          label="类型名称"
          value={typeName}
          onChange={setTypeName}
          error={touched
            ? nameError
            : null}
        />

        <TextField
          label="排序号"
          value={sortOrder}
          onChange={setSortOrder}
          error={touched
            ? orderError
            : null}
        />

        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={event => setEnabled(event.target.checked)}
            className="size-4 accent-amber"
          />
          启用该类型
        </label>

        <TextField
          label="备注"
          value={remark}
          onChange={setRemark}
        />
        <p className="-mt-2 text-xs text-ink-3">更新时留空表示不修改（后端的空串语义）。</p>

        {mutation.error !== null && (
          <p role="alert" className="text-sm text-alert">{mutation.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={mutation.isPending}>取消</Button>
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

// ---- 表单对话框：条目 ----

interface EntryFormDialogProps {
  readonly mode: "create" | "edit"
  readonly typeCode: string
  readonly typeName: string
  readonly initial?: DictEntryRecord
  readonly onClose: () => void
}

function EntryFormDialog({ mode, typeCode, typeName, initial, onClose }: EntryFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateDictEntry()
  const update = useUpdateDictEntry()
  const mutation = mode === "create"
    ? create
    : update

  const [value, setValue] = useState(initial?.value ?? "")
  const [label, setLabel] = useState(initial?.label ?? "")
  const [numericText, setNumericText] = useState(initial?.numeric === null || initial === undefined
    ? ""
    : String(initial.numeric))
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const valueError = mode === "create" && value.trim() === ""
    ? "值必填（与类型编码一起构成业务键）"
    : null
  const labelError = label.trim() === ""
    ? "标签必填"
    : null
  const orderValue = Number(sortOrder.trim() === ""
    ? Number.NaN
    : sortOrder)
  const orderError = Number.isInteger(orderValue)
    ? null
    : "排序号必须是整数"
  const numericTrimmed = numericText.trim()
  const numericError = numericTrimmed !== "" && !Number.isInteger(Number(numericTrimmed))
    ? "数值必须是整数（留空表示不设数值）"
    : null
  const invalid = valueError !== null || labelError !== null || orderError !== null || numericError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const draft: DictEntryDraft = {
      value: value.trim(),
      label: label.trim(),
      numericText: numericTrimmed,
      sortOrder: orderValue,
      enabled,
      remark: remark.trim()
    }
    const done = { onSuccess: onClose }
    if (mode === "create") {
      create.mutate({ typeCode, draft }, done)
    } else {
      update.mutate({ id: initial?.id ?? "", draft }, done)
    }
  }

  const title = mode === "create"
    ? "新建字典项"
    : "编辑字典项"

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${formId}-title`}
      className="w-full max-w-lg border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        className="flex flex-col gap-4 p-6"
      >
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">{title}</h2>
        <p className="-mt-2 text-xs text-ink-3">
          类型：
          <span className="num">{typeCode}</span>
          {typeName !== "" && `（${typeName}）`}
        </p>

        <TextField
          label="值"
          value={value}
          onChange={setValue}
          error={touched
            ? valueError
            : null}
          autoFocus={mode === "create"}
        />
        {mode === "create"
          ? (
              <p className="-mt-2 text-xs text-ink-3">
                与类型编码一起构成业务键（
                <span className="num">
                  {`${typeCode}:${value === ""
                    ? "value"
                    : value}`}
                </span>
                ），创建后不可修改。
              </p>
            )
          : <p className="-mt-2 text-xs text-ink-3">值与类型编码是业务键，不可修改。</p>}

        <TextField
          label="标签"
          value={label}
          onChange={setLabel}
          error={touched
            ? labelError
            : null}
        />

        <TextField
          label="数值（可选）"
          value={numericText}
          onChange={setNumericText}
          error={touched
            ? numericError
            : null}
        />
        <p className="-mt-2 text-xs text-ink-3">
          {mode === "edit"
            ? "留空表示清除数值；0 是一个合法值，与「未设置」不同。"
            : "留空表示不设数值。"}
        </p>

        <TextField
          label="排序号"
          value={sortOrder}
          onChange={setSortOrder}
          error={touched
            ? orderError
            : null}
        />

        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={event => setEnabled(event.target.checked)}
            className="size-4 accent-amber"
          />
          启用该条目
        </label>

        <TextField
          label="备注"
          value={remark}
          onChange={setRemark}
        />
        <p className="-mt-2 text-xs text-ink-3">更新时留空表示不修改（后端的空串语义）。</p>

        {mutation.error !== null && (
          <p role="alert" className="text-sm text-alert">{mutation.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={mutation.isPending}>取消</Button>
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

// ---- 删除确认 ----

interface DeleteTypeDialogProps {
  readonly type: DictTypeRecord
  /** 已知该类型下的条目数；0 表示未选中该类型、数字未知 */
  readonly entryCount: number
  readonly onClose: () => void
}

function DeleteTypeDialog({ type, entryCount, onClose }: DeleteTypeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteDictType()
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
      className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">删除字典类型</h2>
        <p className="text-sm text-ink-2">
          确认删除类型
          {" "}
          <span className="text-ink">
            {type.typeName === ""
              ? type.id
              : type.typeName}
          </span>
          （
          <span className="num">{type.id}</span>
          ）？
        </p>
        <p role="alert" className="text-sm text-alert">
          该操作会级联删除它下面的
          {" "}
          {entryCount > 0
            ? `全部 ${formatInt(entryCount)} 条`
            : "全部"}
          {" "}
          字典项，不可撤销。
        </p>

        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate(type.id, { onSuccess: onClose })}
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

interface DeleteEntryDialogProps {
  readonly entry: DictEntryRecord
  readonly onClose: () => void
}

function DeleteEntryDialog({ entry, onClose }: DeleteEntryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteDictEntry()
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
      className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">删除字典项</h2>
        <p className="text-sm text-ink-2">
          确认删除条目
          {" "}
          <span className="text-ink">
            {entry.label === ""
              ? entry.value
              : entry.label}
          </span>
          （
          <span className="num">{entry.id}</span>
          ）？
        </p>

        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate({ id: entry.id, typeCode: entry.typeCode }, { onSuccess: onClose })}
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

// ---- 表格单元与筛选 ----

function Th({ children, className = "" }: { readonly children: ReactNode, readonly className?: string }) {
  return (
    <th scope="col" className={`border-b border-line-strong bg-surface px-3 py-2.5 text-left font-display text-xs font-semibold text-ink-2 ${className ?? ""}`}>
      {children}
    </th>
  )
}

function Td({ children, className = "" }: { readonly children: ReactNode, readonly className?: string }) {
  return (
    <td className={`px-3 py-2.5 align-middle text-ink-2 ${className ?? ""}`}>
      {children}
    </td>
  )
}

/** 类型筛选：客户端做（该接口无查询参数，全量返回） */
function filterTypes(list: DictTypeList | undefined, keyword: string): readonly DictTypeRecord[] {
  const items = list?.items ?? []
  const needle = keyword.trim().toLowerCase()
  if (needle === "") {
    return items
  }
  return items.filter(item => item.id.toLowerCase().includes(needle)
    || item.typeName.toLowerCase().includes(needle)
    || item.remark.toLowerCase().includes(needle))
}

/** 条目筛选：客户端做（该类型下的列表已整体取回，筛选不改变请求口径） */
function filterEntries(items: readonly DictEntryRecord[], keyword: string): readonly DictEntryRecord[] {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") {
    return items
  }
  return items.filter(item => item.value.toLowerCase().includes(needle)
    || item.label.toLowerCase().includes(needle)
    || item.remark.toLowerCase().includes(needle))
}

/** 显式导出列表类型名，供测试与外部引用（避免直接依赖 useDicts 的返回类型推导） */
export type { DictEntryList, DictTypeList }
