import type { EditableKind, MenuDraft } from "./use-menus"
import type { MenuNode } from "@/shared/api/domain"
import { ChevronDown, ChevronRight, Plus, RefreshCw, Search } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { countMenuNodes } from "@/shared/api/mapping"
import { formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { Segmented } from "@/shared/ui/segmented"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { useCreateMenu, useDeleteMenu, useMenuTree, useUpdateMenu } from "./use-menus"

/**
 * 菜单管理页。
 *
 * 契约事实（来自后端 openapi.yaml 与 menu biz）：
 *   - GET /v1/menu 返回**整棵树**（根数组，children 递归，各层按 order 升序），
 *     total 是含子孙的节点总数，没有查询参数——筛选只能在客户端做；
 *   - DELETE 是**级联删除**：该节点连同整棵子树一起删；
 *   - PUT 用空串表示「不修改」，所以清空某个字段不会把它清掉（表单里明说）。
 */
export function MenuPage() {
  const source = useSource()
  const tree = useMenuTree()
  const [keyword, setKeyword] = useState("")
  /** 折叠的节点 id 集合；默认全部展开（菜单树通常不大，先看全貌） */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set<string>())
  const [creating, setCreating] = useState<{ readonly parentId: string } | null>(null)
  const [editing, setEditing] = useState<MenuNode | null>(null)
  const [deleting, setDeleting] = useState<MenuNode | null>(null)

  useEffect(() => {
    document.title = "菜单 · bald-admin"
  }, [])

  const writable = source === "live"
  const nodes = useMemo(() => tree.data?.nodes ?? [], [tree.data])
  const filtering = keyword.trim() !== ""

  // 筛选时保留「自己命中」或「子孙命中」的节点，其余剪掉；命中祖先的子树整棵保留
  const visible = useMemo(() => filterTree(nodes, keyword), [nodes, keyword])
  // 筛选状态下强制展开：把命中的深层节点藏在折叠里等于没筛
  const rows = useMemo(
    () => flatten(visible, 0, filtering
      ? new Set<string>()
      : collapsed),
    [visible, collapsed, filtering]
  )

  function toggle(id: string): void {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const expandable = useMemo(() => rows.filter(row => row.node.children.length > 0).map(row => row.node.id), [rows])
  const allCollapsed = expandable.length > 0 && expandable.every(id => collapsed.has(id))

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">菜单管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按标题、名称、ID、路径或组件筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：标题 / 名称 / ID / 路径"
              className="h-9 w-full min-w-0 max-w-64 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
          <span className="hidden text-xs text-ink-3 sm:inline">客户端筛选（该接口返回整棵树，无查询参数）</span>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:gap-3">
            <span className="num whitespace-nowrap text-xs text-ink-3">
              共
              {" "}
              {formatInt(tree.data?.total ?? 0)}
              {" 个节点"}
              {filtering && ` · 显示 ${formatInt(countMenuNodes(visible))}`}
              {source === "demo" && "（演示数据）"}
            </span>
            <Button
              variant="ghost"
              className="h-9 shrink-0 whitespace-nowrap px-3 text-xs"
              onClick={() => setCollapsed(allCollapsed
                ? new Set<string>()
                : new Set(expandable))}
              disabled={expandable.length === 0}
            >
              {allCollapsed
                ? "全部展开"
                : "全部折叠"}
            </Button>
            <IconButton aria-label="刷新" onClick={() => void tree.refetch()} disabled={tree.isFetching}>
              <RefreshCw className={`size-4 ${tree.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
            </IconButton>
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 shrink-0 whitespace-nowrap"
              onClick={() => setCreating({ parentId: "" })}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建根节点
            </Button>
          </div>
        </div>

        {!writable && (
          <p className="border border-line bg-surface px-5 py-2 text-xs text-ink-3 [text-wrap:pretty]">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑、启停与删除。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {tree.status === "pending" && <LoadingState label="正在读取菜单树" />}
        {tree.status === "error" && (
          <ErrorState message={tree.error.message} onRetry={() => void tree.refetch()} />
        )}
        {tree.status === "success" && (
          rows.length === 0
            ? (
                <EmptyState>
                  {filtering
                    ? `没有匹配「${keyword.trim()}」的菜单节点`
                    : "还没有菜单节点"}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[52rem] border-collapse text-sm">
                  <caption className="sr-only">菜单树（缩进表示层级，可展开折叠）</caption>
                  <thead className="sticky top-0">
                    <tr className="text-left">
                      <Th>标题</Th>
                      <Th>类型</Th>
                      <Th>路径 / 组件</Th>
                      <Th className="w-16">排序</Th>
                      <Th className="w-16">状态</Th>
                      <Th>
                        <span className="sr-only">操作</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ node, depth }) => (
                      <MenuRow
                        key={node.id}
                        node={node}
                        depth={depth}
                        collapsed={collapsed.has(node.id)}
                        filtering={filtering}
                        writable={writable}
                        onToggle={() => toggle(node.id)}
                        onAddChild={() => setCreating({ parentId: node.id })}
                        onEdit={() => setEditing(node)}
                        onDelete={() => setDeleting(node)}
                      />
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {creating !== null && (
        <MenuFormDialog
          mode="create"
          parentId={creating.parentId}
          parentTitle={titleOf(nodes, creating.parentId)}
          onClose={() => setCreating(null)}
        />
      )}
      {editing !== null && (
        <MenuFormDialog
          mode="edit"
          initial={editing}
          parentTitle={titleOf(nodes, editing.parentId)}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting !== null && (
        <DeleteDialog node={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  )
}

interface Row {
  readonly node: MenuNode
  readonly depth: number
}

function matches(node: MenuNode, needle: string): boolean {
  return [
    node.title,
    node.name,
    node.id,
    node.path,
    node.component
  ]
    .some(field => field.toLowerCase().includes(needle))
}

function filterTree(nodes: readonly MenuNode[], keyword: string): readonly MenuNode[] {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") {
    return nodes
  }
  const out: MenuNode[] = []
  for (const node of nodes) {
    if (matches(node, needle)) {
      // 自己命中：整棵子树保留（用户找的是这一支，祖先链也要看得到）
      out.push(node)
      continue
    }
    const kids = filterTree(node.children, needle)
    if (kids.length > 0) {
      out.push({ ...node, children: kids })
    }
  }
  return out
}

function flatten(nodes: readonly MenuNode[], depth: number, collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = []
  for (const node of nodes) {
    rows.push({ node, depth })
    if (node.children.length > 0 && !collapsed.has(node.id)) {
      rows.push(...flatten(node.children, depth + 1, collapsed))
    }
  }
  return rows
}

/** 在整棵树里按 id 找标题（对话框里显示父节点用） */
function titleOf(nodes: readonly MenuNode[], id: string): string {
  if (id === "") {
    return "—（根节点）"
  }
  for (const node of nodes) {
    if (node.id === id) {
      return node.title === ""
        ? node.id
        : node.title
    }
    const hit = titleOf(node.children, id)
    if (hit !== "") {
      return hit
    }
  }
  return id
}

const KIND_LABEL: Record<MenuNode["kind"], string> = {
  catalog: "目录",
  menu: "菜单",
  button: "按钮",
  unknown: "未知"
}

interface MenuRowProps {
  readonly node: MenuNode
  readonly depth: number
  readonly collapsed: boolean
  readonly filtering: boolean
  readonly writable: boolean
  readonly onToggle: () => void
  readonly onAddChild: () => void
  readonly onEdit: () => void
  readonly onDelete: () => void
}

function MenuRow({ node, depth, collapsed, filtering, writable, onToggle, onAddChild, onEdit, onDelete }: MenuRowProps) {
  const hasChildren = node.children.length > 0
  const display = node.title === ""
    ? node.name
    : node.title

  return (
    <tr className={`border-t border-line/70 transition-colors duration-150 hover:bg-raised ${node.enabled ? "" : "opacity-60"}`}>
      <td className="px-4 py-2 text-ink-2">
        {/* 缩进承担层级信息，展开按钮承担可操作状态——两者都不靠颜色 */}
        <div className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 1.25}rem` }}>
          {hasChildren
            ? (
                <button
                  type="button"
                  onClick={onToggle}
                  aria-expanded={!collapsed}
                  aria-label={`${collapsed
                    ? "展开"
                    : "折叠"}${display === ""
                    ? node.id
                    : display}`}
                  className="inline-flex size-5 items-center justify-center text-ink-3 hover:text-ink"
                >
                  {collapsed
                    ? <ChevronRight className="size-4" aria-hidden="true" />
                    : <ChevronDown className="size-4" aria-hidden="true" />}
                </button>
              )
            : <span className="inline-block size-5" aria-hidden="true" />}
          <span className={node.enabled
            ? "text-ink"
            : "text-ink-2"}
          >
            {display === ""
              ? "（未命名）"
              : display}
          </span>
          <span className="num text-xs text-ink-3">{node.id}</span>
          {filtering && hasChildren && collapsed && (
            <span className="text-xs text-ink-3">（筛选中，子孙已展开）</span>
          )}
        </div>
      </td>
      <td className="px-4 py-2">
        <span className="border border-line px-1.5 py-0.5 text-xs text-ink-2">{KIND_LABEL[node.kind]}</span>
      </td>
      <td className="px-4 py-2">
        {node.kind === "menu"
          ? (
              <span className="flex flex-wrap gap-x-2">
                <span className="num text-ink-2">
                  {node.path === ""
                    ? "—"
                    : node.path}
                </span>
                {node.component !== "" && <span className="text-xs text-ink-3">{node.component}</span>}
              </span>
            )
          : <span className="text-ink-3">—</span>}
      </td>
      <td className="num px-4 py-2 text-ink-2">{node.order}</td>
      <td className="px-4 py-2">
        <span className={node.enabled
          ? "text-ink-2"
          : "text-ink-3"}
        >
          {node.enabled
            ? "启用"
            : "停用"}
        </span>
      </td>
      <td className="px-4 py-2">
        <div className="flex gap-3">
          {(node.kind === "catalog" || node.kind === "menu") && (
            <button
              type="button"
              onClick={onAddChild}
              disabled={!writable}
              className="text-ink-2 underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline disabled:text-ink-3 disabled:no-underline"
            >
              子节点
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            disabled={!writable}
            className="text-amber underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline disabled:text-ink-3 disabled:no-underline"
          >
            编辑
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={!writable}
            className="text-ink-2 underline-offset-4 transition-colors duration-150 hover:text-alert hover:underline disabled:text-ink-3 disabled:no-underline"
          >
            删除
          </button>
        </div>
      </td>
    </tr>
  )
}

type FormMode = "create" | "edit"

interface MenuFormDialogProps {
  readonly mode: FormMode
  readonly initial?: MenuNode
  readonly parentId?: string
  readonly parentTitle: string
  readonly onClose: () => void
}

const KIND_OPTIONS: readonly { readonly value: EditableKind, readonly label: string }[] = [
  { value: "catalog", label: "目录" },
  { value: "menu", label: "菜单" },
  { value: "button", label: "按钮" }
]

function MenuFormDialog({ mode, initial, parentId = "", parentTitle, onClose }: MenuFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateMenu()
  const update = useUpdateMenu()
  const mutation = mode === "create"
    ? create
    : update

  const [id, setId] = useState(initial?.id ?? "")
  const [kind, setKind] = useState<EditableKind>(
    initial === undefined || initial.kind === "unknown"
      ? "menu"
      : initial.kind
  )
  const [name, setName] = useState(initial?.name ?? "")
  const [title, setTitle] = useState(initial?.title ?? "")
  const [path, setPath] = useState(initial?.path ?? "")
  const [component, setComponent] = useState(initial?.component ?? "")
  const [icon, setIcon] = useState(initial?.icon ?? "")
  const [order, setOrder] = useState(String(initial?.order ?? 0))
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const idError = mode === "create" && id.trim() === ""
    ? "ID 必填（业务编码，如 sys.user）"
    : null
  const orderValue = Number(order.trim() === ""
    ? Number.NaN
    : order)
  const orderError = Number.isInteger(orderValue)
    ? null
    : "排序号必须是整数"
  const invalid = idError !== null || orderError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const draft: MenuDraft = {
      id: id.trim(),
      parentId: mode === "create"
        ? parentId
        : initial?.parentId ?? "",
      kind,
      name: name.trim(),
      title: title.trim(),
      path: kind === "menu"
        ? path.trim()
        : "",
      component: kind === "menu"
        ? component.trim()
        : "",
      icon: icon.trim(),
      order: orderValue,
      enabled,
      remark: remark.trim()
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
      className="w-full max-w-lg border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form
        className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-6"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">
          {mode === "create"
            ? "新建菜单节点"
            : `编辑节点 · ${initial?.title === "" || initial?.title === undefined
              ? initial?.id ?? ""
              : initial.title}`}
        </h2>

        <p className="text-xs text-ink-3">
          父节点：
          {parentTitle}
        </p>

        <TextField
          label="ID"
          value={id}
          onChange={setId}
          autoFocus={mode === "create"}
          error={touched
            ? idError
            : null}
        />
        {mode === "edit" && <p className="-mt-2 text-xs text-ink-3">ID 是业务主键，创建后不可改。</p>}

        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-ink-2">类型</span>
          <Segmented
            label="节点类型"
            options={KIND_OPTIONS}
            value={kind}
            onChange={setKind}
          />
          <span className="text-xs text-ink-3">
            目录只做分组；菜单需要路径与组件；按钮是权限点，没有路由。
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <TextField label="标题（侧边栏文案）" value={title} onChange={setTitle} autoFocus={mode === "edit"} />
          <TextField label="名称（业务标识）" value={name} onChange={setName} />
        </div>

        {kind === "menu" && (
          <div className="grid grid-cols-2 gap-3">
            <TextField label="路径（如 /users）" value={path} onChange={setPath} />
            <TextField label="组件（如 UserList）" value={component} onChange={setComponent} />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <TextField label="图标（名称）" value={icon} onChange={setIcon} />
          <TextField
            label="排序号（同级升序）"
            value={order}
            onChange={setOrder}
            error={touched
              ? orderError
              : null}
          />
        </div>

        <TextField label="备注" value={remark} onChange={setRemark} />

        {mode === "edit" && (
          <div className="flex items-center gap-2">
            <input
              id={`${formId}-enabled`}
              type="checkbox"
              checked={enabled}
              onChange={event => setEnabled(event.target.checked)}
              className="size-4 accent-amber"
            />
            <label htmlFor={`${formId}-enabled`} className="text-sm text-ink-2">启用</label>
          </div>
        )}

        <p className="text-xs text-ink-3">
          接口以空串表示「不修改」，所以把某个字段清空不会真的清掉它。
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
  readonly node: MenuNode
  readonly onClose: () => void
}

function DeleteDialog({ node, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteMenu()
  const titleId = useId()
  const total = countMenuNodes([node])
  const descendants = total - 1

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
        <h2 id={titleId} className="font-display text-base font-semibold">删除菜单节点</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="text-ink">
            {node.title === ""
              ? node.id
              : node.title}
          </span>
          （
          {node.id}
          ）？
        </p>
        {descendants > 0 && (
          <p role="alert" className="text-sm text-alert">
            该操作会级联删除它的
            {" "}
            {formatInt(descendants)}
            {" "}
            个子孙节点，不可撤销。
          </p>
        )}

        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate(node.id, { onSuccess: onClose })}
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
