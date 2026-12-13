import type { UserRecord } from "@/shared/api/domain"
import { Plus, RefreshCw, Search } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { useCreateUser, useDeleteUser, useUpdateUser, useUserPage } from "./use-users"

/**
 * 用户管理页。
 *
 * 契约事实（来自后端 openapi.yaml）：
 *   - GET /v1/user 没有查询参数，一次返回当前租户全部用户与 total；
 *   - POST /v1/user、PUT/DELETE /v1/user/{id} 是写操作，租户由后端从上下文注入。
 * 因此筛选只能在客户端做——不假装后端支持服务端搜索（那会让分页语义失真）。
 */
export function UsersPage() {
  const source = useSource()
  const page = useUserPage()
  const [keyword, setKeyword] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<UserRecord | null>(null)
  const [deleting, setDeleting] = useState<UserRecord | null>(null)

  useEffect(() => {
    document.title = "用户 · bald-admin"
  }, [])

  // users 在 useMemo 内取：写成外层常量会让依赖每次渲染都变，
  // 等于白算一遍（react/exhaustive-deps 也会报警）
  const filtered = useMemo(() => {
    const users = page.data?.users ?? []
    const needle = keyword.trim().toLowerCase()
    if (needle === "") {
      return users
    }
    return users.filter(user => user.id.toLowerCase().includes(needle)
      || user.username.toLowerCase().includes(needle)
      || user.roles.some(role => role.toLowerCase().includes(needle)))
  }, [page.data, keyword])

  const writable = source === "live"

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">用户管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-row flex-wrap items-center gap-x-4 gap-y-3 border-b-0 px-5 py-3">
          <label className="flex items-center gap-2">
            <span className="sr-only">按用户名、ID 或角色筛选</span>
            <Search className="size-4 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：用户名 / ID / 角色"
              className="h-9 w-56 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
          <span className="text-xs text-ink-3">客户端筛选（后端该接口无查询参数）</span>

          <div className="ml-auto flex items-center gap-3">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(page.data?.total ?? 0)}
              {" 人"}
              {keyword.trim() !== ""
                && ` · 匹配 ${formatInt(filtered.length)}`}
              {source === "demo" && "（演示数据）"}
            </span>
            <IconButton aria-label="刷新" onClick={() => void page.refetch()} disabled={page.isFetching}>
              <RefreshCw className={`size-4 ${page.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
            </IconButton>
            {/* 不可写时用 ghost：禁用的实心主按钮仍像可点，是演示模式下的误导 */}
            <Button
              variant={writable ? "primary" : "ghost"}
              className="h-9"
              onClick={() => setCreating(true)}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建用户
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
        {page.status === "pending" && <LoadingState label="正在读取用户" />}
        {page.status === "error" && (
          <ErrorState message={page.error.message} onRetry={() => void page.refetch()} />
        )}
        {page.status === "success" && (
          filtered.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "当前租户还没有用户"
                    : `没有匹配「${keyword.trim()}」的用户`}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <caption className="sr-only">用户列表</caption>
                  <thead className="sticky top-0">
                    <tr className="text-left">
                      <Th>ID</Th>
                      <Th>用户名</Th>
                      <Th>角色</Th>
                      <Th>创建时间</Th>
                      <Th>
                        <span className="sr-only">操作</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(user => (
                      <tr key={user.id} className="border-t border-line/70 transition-colors duration-150 hover:bg-raised">
                        <Td className="num">{user.id}</Td>
                        <Td>{user.username}</Td>
                        <Td>
                          {user.roles.length === 0
                            ? <span className="text-ink-3">无角色</span>
                            : user.roles.map(role => (
                                <span key={role} className="mr-1.5 border border-line px-1.5 py-0.5 text-xs text-ink-2">
                                  {role}
                                </span>
                              ))}
                        </Td>
                        <Td className="num whitespace-nowrap">
                          {user.createdAt !== null
                            ? formatDateTime(user.createdAt)
                            : "—"}
                        </Td>
                        <Td>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              onClick={() => setEditing(user)}
                              disabled={!writable}
                              className="text-amber underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline disabled:text-ink-3 disabled:no-underline"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(user)}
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

      {creating && (
        <UserFormDialog
          mode="create"
          onClose={() => setCreating(false)}
        />
      )}
      {editing !== null && (
        <UserFormDialog
          mode="edit"
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting !== null && (
        <DeleteDialog
          user={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

type FormMode = "create" | "edit"

interface UserFormDialogProps {
  readonly mode: FormMode
  readonly initial?: UserRecord
  readonly onClose: () => void
}

/** 创建 / 编辑共用一个对话框：字段相同，差在 ID 只读、密码可留空 */
function UserFormDialog({ mode, initial, onClose }: UserFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateUser()
  const update = useUpdateUser()
  const mutation = mode === "create"
    ? create
    : update

  const [id, setId] = useState(initial?.id ?? "")
  const [username, setUsername] = useState(initial?.username ?? "")
  const [password, setPassword] = useState("")
  const [roles, setRoles] = useState(initial?.roles.join(", ") ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const idError = mode === "create" && id.trim() === ""
    ? "ID 必填（业务编码，如 u-alice）"
    : null
  const usernameError = username.trim() === ""
    ? "用户名必填"
    : null
  const passwordError = mode === "create" && password === ""
    ? "创建时必须设置密码"
    : null
  const invalid = idError !== null || usernameError !== null || passwordError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const parsedRoles = roles
      .split(",")
      .map(role => role.trim())
      .filter(role => role !== "")
    const draft = {
      id: id.trim(),
      username: username.trim(),
      roles: parsedRoles,
      password
    }
    if (mode === "create") {
      create.mutate(draft, { onSuccess: onClose })
    } else {
      update.mutate({ id: initial?.id ?? id.trim(), draft }, { onSuccess: onClose })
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
            ? "新建用户"
            : `编辑用户 · ${initial?.username ?? ""}`}
        </h2>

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

        <TextField
          label="用户名"
          value={username}
          onChange={setUsername}
          autoFocus={mode === "edit"}
          error={touched
            ? usernameError
            : null}
        />

        <TextField
          label={mode === "create"
            ? "密码"
            : "新密码（留空表示不改）"}
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete="new-password"
          error={touched
            ? passwordError
            : null}
        />

        <TextField
          label="角色（逗号分隔，如 admin, viewer）"
          value={roles}
          onChange={setRoles}
        />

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
  readonly user: UserRecord
  readonly onClose: () => void
}

function DeleteDialog({ user, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteUser()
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
        <h2 id={titleId} className="font-display text-base font-semibold">删除用户</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="text-ink">{user.username}</span>
          （
          {user.id}
          ）？该操作不可撤销。
        </p>

        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate(user.id, { onSuccess: onClose })}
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

function Th({ children }: { readonly children: React.ReactNode }) {
  return (
    <th scope="col" className="border-b border-line-strong bg-surface px-4 py-2.5 text-left font-display text-xs font-semibold text-ink-2">
      {children}
    </th>
  )
}

function Td({ children, className = "" }: { readonly children: React.ReactNode, readonly className?: string }) {
  return <td className={`px-4 py-2 text-ink-2 ${className}`}>{children}</td>
}
