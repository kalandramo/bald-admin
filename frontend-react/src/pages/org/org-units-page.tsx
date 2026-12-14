import type { OrgUnitDraft } from "./use-org-units"
import type { OrgUnitKind, OrgUnitNode } from "@/shared/api/domain"
import { ChevronDown, ChevronRight, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { ApiFailure } from "@/shared/api/http"
import { formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { useCreateOrgUnit, useDeleteOrgUnit, useOrgUnitChildren, useOrgUnitRoots, useUpdateOrgUnit } from "./use-org-units"

/**
 * 组织单元页（**懒加载树**，与其他页不同）。
 *
 * 契约事实（实测确认，与菜单页恰好相反）：
 *   - `GET /v1/org-units` **只返回根节点**，`children` 不预填，且分页；
 *   - 子节点走 `GET /v1/org-units/{code}/children`：分页、**不递归**、只给直接子节点；
 *   - `DELETE` **有子节点时拒绝**（400 `org/has_children`）——菜单是级联删，这里不是；
 *   - `PUT` 的 `parent_id` 传空 = **不改父**（不能靠它把节点移为根）；换父会做防环，
 *     冲突回 400 `org/cycle`；
 *   - `meta.total` 在契约里是 **string**（proto int64），映射层已 parse。
 *
 * 所以这里的树不是一次拉全的：展开某个节点才发那一次请求，未展开与「确实没有子节点」
 * 因此可区分。父节点候选也只用**已加载**的节点，不做全量预取。
 */
const KIND_OPTIONS: readonly { readonly value: OrgUnitKind, readonly label: string }[] = [
  { value: "company", label: "公司" },
  { value: "division", label: "事业部" },
  { value: "department", label: "部门" },
  { value: "team", label: "小组" },
  { value: "project", label: "项目" },
  { value: "committee", label: "委员会" },
  { value: "region", label: "大区" },
  { value: "subsidiary", label: "子公司" },
  { value: "branch", label: "办事处" },
  { value: "other", label: "其他" }
]

function kindLabel(kind: OrgUnitKind): string {
  return KIND_OPTIONS.find(option => option.value === kind)?.label ?? "未知"
}

/**
 * 把写入错误翻译成可执行的下一步。三处语义各不相同，不能都显示成「操作失败」：
 *   - `org/has_children`：有子节点，先删子节点（**不是**级联删除）；
 *   - `org/cycle`：父节点选到了自己的子孙（或自己）；
 *   - `org/conflict`：code 已被占用（code 是业务主键）。
 */
function writeErrorMessage(error: Error | null): string | null {
  if (error === null) {
    return null
  }
  if (error instanceof ApiFailure && error.detail.kind === "http") {
    switch (error.detail.reason) {
      case "org/has_children":
        return `${error.detail.message}——本域不做级联删除，先把它的子节点删掉或移走`
      case "org/cycle":
        return `${error.detail.message}——不能把节点挂到自己或自己的子孙下`
      case "org/conflict":
        return `${error.detail.message}——编码已被占用（它是业务主键，不能重复）`
      default:
        return error.detail.message
    }
  }
  return error.message
}

export function OrgUnitsPage() {
  const source = useSource()
  const writable = source === "live"
  const [page, setPage] = useState(1)
  const roots = useOrgUnitRoots(page)

  // 展开状态与「每个节点已加载的子节点」都放这里：子节点请求由节点行自己发起
  // （见 OrgRow 的 useOrgUnitChildren），本组件只维护展开集合与新建/编辑目标。
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [creating, setCreating] = useState<{ readonly parentCode: string } | null>(null)
  const [editing, setEditing] = useState<OrgUnitNode | null>(null)
  const [removing, setRemoving] = useState<OrgUnitNode | null>(null)

  const toggle = useCallback((code: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(code)) {
        next.delete(code)
      } else {
        next.add(code)
      }
      return next
    })
  }, [])

  const total = roots.data?.total ?? 0
  const totalPages = roots.data?.totalPages ?? 1

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">组织单元</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <div className="min-w-0">
            <span className="text-sm text-ink">组织架构</span>
            <span className="ml-3 text-xs text-ink-3">
              根节点分页，展开时才取子节点（子节点接口分页且不递归）
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(total)}
              {" 个根节点"}
            </span>
            <IconButton
              aria-label="重新读取根节点"
              onClick={() => void roots.refetch()}
              className="h-8 w-8"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 whitespace-nowrap"
              onClick={() => setCreating({ parentCode: "" })}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建根节点
            </Button>
          </div>
        </div>

        {!writable && (
          <p className="panel border-b-0 px-5 py-2 text-xs text-ink-3">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑与删除。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {roots.isPending && <LoadingState label="正在读取根节点" />}
        {roots.isError && (
          <ErrorState message={roots.error.message} onRetry={() => void roots.refetch()} />
        )}
        {roots.data !== undefined && (
          roots.data.items.length === 0
            ? (
                <EmptyState>
                  还没有组织单元。从「新建根节点」开始，再逐层往下建子节点。
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[44rem] border-collapse text-sm">
                  <caption className="sr-only">组织单元树（根节点分页，子节点懒加载）</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-3">
                      <th scope="col" className="px-3 py-2 font-normal">名称 / 编码</th>
                      <th scope="col" className="px-3 py-2 font-normal">类型</th>
                      <th scope="col" className="px-3 py-2 font-normal">负责人</th>
                      <th scope="col" className="px-3 py-2 font-normal">层级路径</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roots.data.items.map(node => (
                      <OrgRow
                        key={node.id}
                        node={node}
                        depth={0}
                        expanded={expanded}
                        onToggle={toggle}
                        writable={writable}
                        onCreateChild={parentCode => setCreating({ parentCode })}
                        onEdit={setEditing}
                        onRemove={setRemoving}
                      />
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs text-ink-3">
          <span className="num">
            第
            {" "}
            {formatInt(roots.data?.currentPage ?? page)}
            {" / "}
            {formatInt(totalPages)}
            {" 页"}
          </span>
          <Button
            variant="ghost"
            className="h-8 px-3 text-xs"
            onClick={() => setPage(current => Math.max(1, current - 1))}
            disabled={page <= 1}
          >
            上一页
          </Button>
          <Button
            variant="ghost"
            className="h-8 px-3 text-xs"
            onClick={() => setPage(current => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages}
          >
            下一页
          </Button>
        </div>
      )}

      {creating !== null && (
        <OrgFormDialog
          mode="create"
          parentCode={creating.parentCode}
          onClose={() => setCreating(null)}
        />
      )}
      {editing !== null && (
        <OrgFormDialog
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

interface OrgRowProps {
  readonly node: OrgUnitNode
  readonly depth: number
  readonly expanded: ReadonlySet<string>
  readonly onToggle: (code: string) => void
  readonly writable: boolean
  readonly onCreateChild: (parentCode: string) => void
  readonly onEdit: (node: OrgUnitNode) => void
  readonly onRemove: (node: OrgUnitNode) => void
}

/**
 * 一行节点 + 其直接子节点（递归渲染已加载的层级）。
 *
 * `useOrgUnitChildren` 只在 `isOpen` 为真时发请求——这就是懒加载：收起/未展开不取数。
 */
function OrgRow({ node, depth, expanded, onToggle, writable, onCreateChild, onEdit, onRemove }: OrgRowProps) {
  const isOpen = expanded.has(node.code)
  const children = useOrgUnitChildren(node.code, isOpen)
  const rows = children.data?.items ?? []

  return (
    <>
      <tr className="border-b border-line/60 align-top">
        <td className="px-3 py-2 text-ink" style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}>
          <div className="flex items-start gap-1">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={`${isOpen
                ? "收起"
                : "展开"}${node.name === ""
                ? node.code
                : node.name}`}
              onClick={() => onToggle(node.code)}
              className="mt-0.5 flex size-5 flex-none items-center justify-center border border-line text-ink-2 hover:border-line-strong hover:text-ink"
            >
              {isOpen
                ? <ChevronDown className="size-3.5" aria-hidden="true" />
                : <ChevronRight className="size-3.5" aria-hidden="true" />}
            </button>
            <div className="min-w-0">
              <div className="truncate">
                {node.name === ""
                  ? node.code
                  : node.name}
              </div>
              <div className="num truncate text-xs text-ink-3">{node.code}</div>
            </div>
          </div>
        </td>
        <td className="px-3 py-2">
          <span className="border border-line-strong px-1.5 py-0.5 text-xs text-ink-2">{kindLabel(node.kind)}</span>
          {!node.enabled && (
            <span className="ml-1 border border-line-strong px-1.5 py-0.5 text-xs text-ink-3">停用</span>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-ink-2">
          {node.leaderName !== ""
            ? node.leaderName
            : node.leaderId !== ""
              ? <span className="num text-xs text-ink-3">{node.leaderId}</span>
              : "—"}
        </td>
        <td className="num whitespace-nowrap px-3 py-2 text-xs text-ink-3">
          {node.path === ""
            ? "—"
            : node.path}
        </td>
        <td className="px-3 py-2 text-right">
          <div className="flex items-center justify-end gap-1">
            <IconButton
              aria-label={`在${node.name === ""
                ? node.code
                : node.name}下新建子节点`}
              onClick={() => onCreateChild(node.code)}
              disabled={!writable}
              className="h-7 w-7"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </IconButton>
            <IconButton
              aria-label={`编辑${node.name === ""
                ? node.code
                : node.name}`}
              onClick={() => onEdit(node)}
              disabled={!writable}
              className="h-7 w-7"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </IconButton>
            <IconButton
              aria-label={`删除${node.name === ""
                ? node.code
                : node.name}`}
              onClick={() => onRemove(node)}
              disabled={!writable}
              className="h-7 w-7"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        </td>
      </tr>

      {isOpen && (
        <>
          {children.isPending && (
            <tr>
              <td colSpan={5} className="px-3 py-2 text-xs text-ink-3" style={{ paddingLeft: `${1.75 + depth * 1.25}rem` }}>
                正在读取直接子节点…
              </td>
            </tr>
          )}
          {children.isError && (
            <tr>
              <td colSpan={5} className="px-3 py-2 text-xs text-alert" style={{ paddingLeft: `${1.75 + depth * 1.25}rem` }}>
                子节点读取失败：
                {children.error.message}
              </td>
            </tr>
          )}
          {children.data !== undefined && rows.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3 py-2 text-xs text-ink-3" style={{ paddingLeft: `${1.75 + depth * 1.25}rem` }}>
                没有直接子节点
              </td>
            </tr>
          )}
          {rows.map(child => (
            <OrgRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              writable={writable}
              onCreateChild={onCreateChild}
              onEdit={onEdit}
              onRemove={onRemove}
            />
          ))}
        </>
      )}
    </>
  )
}

interface OrgFormDialogProps {
  readonly mode: "create" | "edit"
  readonly parentCode?: string
  readonly initial?: OrgUnitNode
  readonly onClose: () => void
}

function OrgFormDialog({ mode, parentCode = "", initial, onClose }: OrgFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateOrgUnit()
  const update = useUpdateOrgUnit()
  // 两者参数形状不同（create 收 draft / update 收 {code,draft}），故分支调用；
  // 共用的只有「进行中」与「错误」这两个读状态，单独取。
  const pending = mode === "create"
    ? create.isPending
    : update.isPending
  const failure = mode === "create"
    ? create.error
    : update.error

  const [code, setCode] = useState(initial?.code ?? "")
  const [name, setName] = useState(initial?.name ?? "")
  const [kind, setKind] = useState<OrgUnitKind>(initial?.kind ?? "department")
  const [parent, setParent] = useState(parentCode)
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [leaderId, setLeaderId] = useState(initial?.leaderId ?? "")
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const codeError = mode === "create" && code.trim() === ""
    ? "编码必填（业务主键，创建后不可改）"
    : null
  const nameError = name.trim() === ""
    ? "名称必填"
    : null

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setTouched(true)
    if (codeError !== null || nameError !== null) {
      return
    }
    const draft: OrgUnitDraft = {
      code: code.trim(),
      name: name.trim(),
      kind,
      // 编辑时留空 = 不改父（后端语义）；要改父必须显式填
      parentCode: parent.trim(),
      enabled,
      sortOrder: Number.parseInt(sortOrder, 10) || 0,
      leaderId: leaderId.trim(),
      remark: remark.trim(),
      description: ""
    }
    if (mode === "create") {
      create.mutate(draft, {
        onSuccess: () => onClose()
      })
    } else {
      update.mutate({ code: initial?.code ?? code.trim(), draft }, {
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
            ? "新建组织单元"
            : "编辑组织单元"}
        </h2>

        <TextField
          label="编码（业务主键）"
          value={code}
          onChange={setCode}
          autoFocus={mode === "create"}
          error={touched
            ? codeError
            : null}
          trailing={mode === "edit"
            ? <span className="text-xs text-ink-3">不可改</span>
            : undefined}
        />
        {mode === "edit" && (
          <p className="-mt-2 text-xs text-ink-3">
            编码不可变（它是业务主键，改它等于换一条记录）。
          </p>
        )}

        <TextField
          label="名称"
          value={name}
          onChange={setName}
          error={touched
            ? nameError
            : null}
        />

        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-ink-2">类型</span>
          <select
            value={kind}
            onChange={event => setKind(event.target.value as OrgUnitKind)}
            className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
          >
            {KIND_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <TextField
          label={mode === "create"
            ? "父节点编码（留空 = 根节点）"
            : "父节点编码（留空 = 不改）"}
          value={parent}
          onChange={setParent}
          error={null}
        />
        <p className="-mt-2 text-xs text-ink-3">
          换父时会做防环校验：不能挂到自己或自己的子孙下（后端回
          {" "}
          <code>org/cycle</code>
          ）。编辑时留空表示**不改父**——本接口不支持把节点移回根。
        </p>

        <TextField
          label="负责人用户 ID（服务端回填姓名；可留空）"
          value={leaderId}
          onChange={setLeaderId}
        />

        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={event => setEnabled(event.target.checked)}
              className="size-4 accent-amber"
            />
            启用
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span>排序号</span>
            <input
              type="number"
              value={sortOrder}
              onChange={event => setSortOrder(event.target.value)}
              className="num h-8 w-20 border border-line-strong bg-ground px-2 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
        </div>

        <TextField
          label="备注"
          value={remark}
          onChange={setRemark}
        />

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
  readonly node: OrgUnitNode
  readonly onClose: () => void
}

/**
 * 删除对话框。**必须提前说清「有子节点会被拒绝」**——本域不级联删除，
 * 让用户在点下去之前就知道要先处理子节点，而不是等一个 400。
 *
 * 导出是为了能被单独渲染成判据：演示模式下删除入口是禁用的（写操作从入口就
 * 不可用），整页测试点不开这个对话框，而它的文案恰恰是最需要钉住的部分。
 */
export function DeleteDialog({ node, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteOrgUnit()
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
        <h2 id={titleId} className="font-display text-base font-semibold">删除组织单元</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="text-ink">
            {node.name === ""
              ? node.code
              : node.name}
          </span>
          ？
        </p>
        <p className="border border-line-strong px-3 py-2 text-xs text-ink-3">
          本域**不做级联删除**：若它还有直接子节点，后端会拒绝（
          <code>org/has_children</code>
          ），请先把子节点删掉或移到别处。
        </p>
        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{writeErrorMessage(remove.error)}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            type="button"
            onClick={() => remove.mutate(node.code, { onSuccess: onClose })}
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
