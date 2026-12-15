import type { TenantDraft } from "./use-tenants"
import type { TenantRecord } from "@/shared/api/domain"
import { Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2 } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { ApiFailure } from "@/shared/api/http"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { TENANT_STATE_OPTIONS, tenantStateLabel, useCreateTenant, useDeleteTenant, useTenants, useUpdateTenant } from "./use-tenants"

/**
 * 租户管理页。**平台级**语义与前几页都不同：
 *
 *   1. 跨租户全量、不分页（列表就是全部），所以没有分页控件；
 *   2. `platform` 是**保护对象**：后端拒绝删除（400 `tenant/platform_protected`），
 *      页面把删除入口直接禁用并标注，而不是让用户点了才吃错误；
 *   3. 状态有**四个**值（多一个「冻结」），且 `CreateTenantRequest` **没有 status**
 *      ——新建恒为启用，所以创建表单里不给状态下拉，只在编辑时可改；
 *   4. 状态读写曾整条断掉（后端 2026-12-15 修）：读侧字段被省略、写侧每次 400。
 *      本页按「写发枚举名、读两种都认」使用映射，闭环由后端判据钉住。
 */
function writeErrorMessage(error: Error | null): string | null {
  if (error === null) {
    return null
  }
  if (error instanceof ApiFailure && error.detail.kind === "http") {
    switch (error.detail.reason) {
      case "tenant/platform_protected":
        return `${error.detail.message}——平台租户是保护对象，不能删除`
      case "tenant/invalid_status":
        return `${error.detail.message}——状态只接受 启用 / 停用 / 冻结`
      case "tenant/missing_required_fields":
        return `${error.detail.message}——编码与名称都必填`
      default:
        return error.detail.message
    }
  }
  return error.message
}

export function TenantsPage() {
  const source = useSource()
  const writable = source === "live"
  const list = useTenants()
  const [keyword, setKeyword] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<TenantRecord | null>(null)
  const [removing, setRemoving] = useState<TenantRecord | null>(null)

  const rows = useMemo(() => list.data?.items ?? [], [list.data])
  const filtered = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    if (needle === "") {
      return rows
    }
    return rows.filter(item =>
      item.id.toLowerCase().includes(needle)
      || item.name.toLowerCase().includes(needle)
      || item.remark.toLowerCase().includes(needle)
    )
  }, [rows, keyword])

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">租户管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按编码、名称或备注筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：编码 / 名称 / 备注"
              className="h-9 w-full min-w-0 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber sm:w-56"
            />
          </label>
          <span className="text-xs text-ink-3">平台上下文：跨租户全量、不分页</span>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(list.data?.total ?? 0)}
              {" 个租户"}
              {keyword.trim() !== "" && ` · 显示 ${formatInt(filtered.length)}`}
            </span>
            <IconButton
              aria-label="重新读取租户"
              onClick={() => void list.refetch()}
              className="h-8 w-8"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 whitespace-nowrap"
              onClick={() => setCreating(true)}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建租户
            </Button>
          </div>
        </div>

        {!writable && (
          <p className="px-5 text-xs text-ink-3">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑与删除。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {list.isPending && <LoadingState label="正在读取租户" />}
        {list.isError && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.data !== undefined && (
          filtered.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "还没有租户"
                    : `没有匹配「${keyword.trim()}」的租户`}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <caption className="sr-only">租户列表（平台级，跨租户全量）</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-3">
                      <th scope="col" className="px-3 py-2 font-normal">编码 / 名称</th>
                      <th scope="col" className="px-3 py-2 font-normal">状态</th>
                      <th scope="col" className="px-3 py-2 font-normal">备注</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 font-normal">创建时间</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(item => (
                      <tr key={item.id} className="border-b border-line/60 align-top">
                        <td className="px-3 py-2">
                          <div className="flex items-start gap-1.5">
                            {item.protected && (
                              <ShieldCheck
                                className="mt-0.5 size-3.5 shrink-0 text-amber"
                                aria-label="受保护租户"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="num whitespace-nowrap text-ink">{item.id}</div>
                              <div className="truncate text-xs text-ink-3">{item.name}</div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <StateBadge state={item.state} />
                        </td>
                        <td className="max-w-64 truncate px-3 py-2 text-ink-2">
                          {item.remark === ""
                            ? <span className="text-xs text-ink-3">—</span>
                            : item.remark}
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2 text-xs text-ink-3">
                          {item.createdAt !== null
                            ? formatDateTime(item.createdAt)
                            : "—"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton
                              aria-label={`编辑${item.name === ""
                                ? item.id
                                : item.name}`}
                              onClick={() => setEditing(item)}
                              disabled={!writable}
                              className="h-7 w-7"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              aria-label={item.protected
                                ? `${item.name} 受保护，不可删除`
                                : `删除${item.name === ""
                                  ? item.id
                                  : item.name}`}
                              onClick={() => setRemoving(item)}
                              // 受保护租户从入口就禁用：后端会拒（400），不该让用户点了才吃错误
                              disabled={!writable || item.protected}
                              className="h-7 w-7"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {creating && (
        <TenantFormDialog mode="create" onClose={() => setCreating(false)} />
      )}
      {editing !== null && (
        <TenantFormDialog
          mode="edit"
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {removing !== null && (
        <DeleteDialog node={removing} onClose={() => setRemoving(null)} />
      )}
    </div>
  )
}

/** 状态徽标：四种状态文案各不相同（冻结≠停用），并配可访问名称。 */
function StateBadge({ state }: { readonly state: TenantRecord["state"] }) {
  const label = tenantStateLabel(state)
  if (state === "unknown") {
    return <span className="border border-line-strong px-1.5 py-0.5 text-xs text-ink-3">未知</span>
  }
  const tone = state === "on"
    ? "text-ink"
    : "text-ink-3"
  return (
    <span className={`border border-line-strong px-1.5 py-0.5 text-xs ${tone}`}>
      {label}
    </span>
  )
}

interface TenantFormDialogProps {
  readonly mode: "create" | "edit"
  readonly initial?: TenantRecord
  readonly onClose: () => void
}

function TenantFormDialog({ mode, initial, onClose }: TenantFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateTenant()
  const update = useUpdateTenant()
  const pending = mode === "create"
    ? create.isPending
    : update.isPending
  const failure = mode === "create"
    ? create.error
    : update.error

  const [id, setId] = useState(initial?.id ?? "")
  const [name, setName] = useState(initial?.name ?? "")
  const [state, setState] = useState<Exclude<TenantRecord["state"], "unknown">>(
    initial !== undefined && initial.state !== "unknown"
      ? initial.state
      : "on"
  )
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const idError = mode === "create" && id.trim() === ""
    ? "编码必填（业务主键，创建后不可改）"
    : null
  const nameError = name.trim() === ""
    ? "名称必填"
    : null

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setTouched(true)
    if (idError !== null || nameError !== null) {
      return
    }
    const draft: TenantDraft = {
      id: id.trim(),
      name: name.trim(),
      state,
      remark: remark.trim()
    }
    if (mode === "create") {
      create.mutate(draft, {
        onSuccess: () => onClose()
      })
    } else {
      update.mutate({ id: initial?.id ?? draft.id, draft }, {
        onSuccess: () => onClose()
      })
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${formId}-title`}
      className="w-full max-w-lg border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-6">
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">
          {mode === "create"
            ? "新建租户"
            : "编辑租户"}
        </h2>

        <TextField
          label="编码（业务主键）"
          value={id}
          onChange={setId}
          autoFocus={mode === "create"}
          error={touched
            ? idError
            : null}
          trailing={mode === "edit"
            ? <span className="text-xs text-ink-3">不可改</span>
            : undefined}
        />
        <TextField
          label="名称"
          value={name}
          onChange={setName}
          error={touched
            ? nameError
            : null}
        />

        {mode === "create"
          ? (
              <p className="border border-line-strong px-3 py-2 text-xs text-ink-3">
                新建租户恒为**启用**：契约的创建请求没有状态字段（后端固定写 ON）。
                需要停用或冻结，创建完成后再编辑。
              </p>
            )
          : (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-ink-2">状态</span>
                <select
                  value={state}
                  onChange={event => setState(event.target.value as Exclude<TenantRecord["state"], "unknown">)}
                  className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
                >
                  {TENANT_STATE_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span className="text-xs text-ink-3">
                  {TENANT_STATE_OPTIONS.find(option => option.value === state)?.hint ?? ""}
                </span>
              </label>
            )}

        <TextField
          label="备注"
          value={remark}
          onChange={setRemark}
        />

        {initial?.protected === true && (
          <p className="text-xs text-ink-3">
            这是受保护租户：可以改状态与备注，但**不能删除**（后端拒绝）。
          </p>
        )}

        {failure !== null && (
          <p role="alert" className="text-sm text-alert">{writeErrorMessage(failure)}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={pending}>取消</Button>
          <Button type="submit" disabled={pending}>
            {pending
              ? "提交中…"
              : mode === "create"
                ? "创建"
                : "保存"}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

interface DeleteDialogProps {
  readonly node: TenantRecord
  readonly onClose: () => void
}

/** 删除确认。受保护租户的删除入口已被禁用，这里仍保留一层说明（防止别处复用时漏掉）。 */
export function DeleteDialog({ node, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteTenant()
  const titleId = useId()

  useEffect(() => {
    const dialogNode = dialogRef.current
    if (dialogNode !== null && !dialogNode.open) {
      dialogNode.showModal()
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
        <h2 id={titleId} className="font-display text-base font-semibold">删除租户</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="num text-ink">{node.id}</span>
          {node.name === ""
            ? null
            : `（${node.name}）`}
          ？
        </p>
        <p className="border border-line-strong px-3 py-2 text-xs text-ink-3">
          删除只移除租户记录本身，**不检查**该租户下是否还有用户、组织或业务数据。
          若还有数据，它们会留在库里但失去归属。
        </p>
        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{writeErrorMessage(remove.error)}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            type="button"
            onClick={() => remove.mutate(node.id, { onSuccess: onClose })}
            disabled={remove.isPending}
          >
            {remove.isPending
              ? "删除中…"
              : "确认删除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
