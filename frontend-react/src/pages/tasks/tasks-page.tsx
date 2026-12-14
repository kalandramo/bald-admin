import type { TaskDraft } from "./use-tasks"
import type { TaskKind, TaskRecord } from "@/shared/api/domain"
import { CircleStop, Pencil, Play, Plus, RefreshCw, RotateCcw, Search, Trash2 } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { ApiFailure } from "@/shared/api/http"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import {
  useBulkTaskAction,
  useControlTask,
  useCreateTask,
  useDeleteTask,
  useTasks,
  useTaskTypeNames,
  useUpdateTask
} from "./use-tasks"

/**
 * 任务管理页。
 *
 * 这一页不是纯 CRUD，三处语义必须在界面上说清（否则用户会误读）：
 *
 *   1. **`running` 是进程内状态**：后端是一个内存 map，进程重启后全部变成未运行，
 *      数据库里没有这一列。所以「运行中」这一列回答的是「本进程此刻是否调度着它」，
 *      不是「它是否被启用」——启不看 `enable` 那一列。
 *   2. **启停需要调度器**：没有调度器时后端返回 503（reason=`task/scheduler_unavailable`）。
 *      这是可诊断的失败，原样把后端文案透出，不显示成「成功」。
 *   3. **`types` 为空不代表「没有类型」**：`GET /v1/tasks/types` 返回的是「已注册的
 *      处理器类型」，空 = 本进程没有注册任何处理器（通常就是没接调度器）。
 *
 * 表单侧：`enable` 在更新时是**无条件覆盖**（不是 set 位），所以每次提交都带当前值；
 * 类型是封闭集但契约给了自由字符串（见 TaskKind 的说明），所以选项写在这里并注明来源。
 */
const KIND_OPTIONS: readonly { readonly value: TaskKind, readonly label: string, readonly hint: string }[] = [
  { value: "PERIODIC", label: "周期", hint: "cron 5 字段：分 时 日 月 周" },
  { value: "DELAY", label: "延时", hint: "入队后延时执行一次" },
  { value: "WAIT_RESULT", label: "等结果", hint: "触发后等待结果回写" }
]

function kindLabel(kind: string): string {
  return KIND_OPTIONS.find(option => option.value === kind)?.label ?? kind
}

/** 后端把「启停失败」错因放在 details[0].reason，这里只挑影响文案的那一类 */
function actionErrorMessage(error: Error | null): string | null {
  if (error === null) {
    return null
  }
  if (error instanceof ApiFailure && error.detail.kind === "http" && error.detail.status === 503) {
    return `${error.detail.message}（本进程没有可用调度器：任务定义可以维护，但启停不会生效）`
  }
  return error.message
}

export function TasksPage() {
  const source = useSource()
  const writable = source === "live"
  const list = useTasks()
  const types = useTaskTypeNames()
  const control = useControlTask()
  const bulk = useBulkTaskAction()

  const [keyword, setKeyword] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<TaskRecord | null>(null)
  const [removing, setRemoving] = useState<TaskRecord | null>(null)

  const rows = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    const items = list.data?.items ?? []
    if (needle === "") {
      return items
    }
    return items.filter(item =>
      item.typeName.toLowerCase().includes(needle)
      || item.kind.toLowerCase().includes(needle)
      || item.remark.toLowerCase().includes(needle)
    )
  }, [list.data, keyword])

  const bulkMessage = bulk.data === undefined
    ? null
    : bulk.data.count === null
      ? bulk.data.message
      : `${bulk.data.message} ${formatInt(bulk.data.count)} 个`
  const bulkError = actionErrorMessage(bulk.error)
  const controlError = actionErrorMessage(control.error)

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">任务管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按类型名、类型或说明筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：类型名 / 类型 / 说明"
              className="h-9 w-full border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber sm:w-64"
            />
          </label>
          <span className="hidden text-xs text-ink-3 lg:inline">客户端筛选（该接口无查询参数）</span>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:gap-3">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(list.data?.total ?? 0)}
              {" 个"}
              {keyword.trim() !== "" && ` · 显示 ${formatInt(rows.length)}`}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                className="h-8 shrink-0 whitespace-nowrap px-2 text-xs"
                onClick={() => bulk.mutate("start")}
                disabled={!writable || bulk.isPending}
                title="启动全部已启用任务（需要调度器）"
              >
                <Play className="size-3.5" aria-hidden="true" />
                启动全部
              </Button>
              <Button
                variant="ghost"
                className="h-8 shrink-0 whitespace-nowrap px-2 text-xs"
                onClick={() => bulk.mutate("stop")}
                disabled={!writable || bulk.isPending}
                title="停止全部运行中任务（幂等）"
              >
                <CircleStop className="size-3.5" aria-hidden="true" />
                停止全部
              </Button>
              <Button
                variant="ghost"
                className="h-8 shrink-0 whitespace-nowrap px-2 text-xs"
                onClick={() => bulk.mutate("restart")}
                disabled={!writable || bulk.isPending}
                title="先停后启"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                重启全部
              </Button>
            </div>
            <IconButton
              aria-label="重新读取任务"
              onClick={() => void list.refetch()}
              className="h-8 w-8"
            >
              <RefreshCw className={list.isFetching
                ? "size-4 animate-spin"
                : "size-4"}
              />
            </IconButton>
            {/* 不可写时用 ghost：禁用的实心主按钮仍像可点，是演示模式下的误导 */}
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 shrink-0 whitespace-nowrap px-3 text-xs"
              onClick={() => setCreating(true)}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建任务
            </Button>
          </div>
        </div>

        <div className="panel gap-2 px-5 py-2 text-xs text-ink-3">
          <p>
            <span className="text-ink-2">已注册处理器类型：</span>
            {types.data === undefined
              ? "读取中…"
              : types.data.length === 0
                ? "无（本进程没有注册任何任务处理器——通常意味着没接调度器，启停会返回 503）"
                : types.data.join("、")}
          </p>
          <p>
            「运行中」是**进程内**状态：进程重启后全部回到未运行，数据库里没有这一列；
            是否停用请看「启用」。
          </p>
        </div>

        {!writable && (
          <p className="panel border-b-0 px-5 py-2 text-xs text-ink-3">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑、删除与启停。
          </p>
        )}

        {(bulkMessage !== null || bulkError !== null || controlError !== null) && (
          <div className="panel border-b-0 px-5 py-2 text-xs">
            {bulkMessage !== null && <p className="text-ink-2">{bulkMessage}</p>}
            {bulkError !== null && <p role="alert" className="text-alert">{bulkError}</p>}
            {controlError !== null && <p role="alert" className="text-alert">{controlError}</p>}
          </div>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {list.status === "pending" && <LoadingState label="正在读取任务" />}
        {list.status === "error" && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.status === "success" && (
          rows.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "还没有任务定义"
                    : `没有匹配「${keyword.trim()}」的任务`}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[52rem] border-collapse text-sm">
                  <caption className="sr-only">任务列表</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-3">
                      <Th>类型名</Th>
                      <Th>类型</Th>
                      <Th>cron</Th>
                      <Th>启用</Th>
                      <Th>运行中</Th>
                      <Th>说明</Th>
                      <Th>创建时间</Th>
                      <Th className="text-right">操作</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(item => (
                      <tr key={item.typeName} className="border-b border-line/60">
                        <Td className="num whitespace-nowrap">{item.typeName}</Td>
                        <Td className="whitespace-nowrap">
                          <span className="border border-line-strong px-1.5 py-0.5 text-xs">
                            {kindLabel(item.kind)}
                          </span>
                        </Td>
                        <Td className="num whitespace-nowrap text-xs text-ink-2">
                          {item.cronSpec === ""
                            ? "—"
                            : item.cronSpec}
                        </Td>
                        <Td>
                          {item.enabled
                            ? <span className="text-xs text-amber">启用</span>
                            : <span className="border border-line-strong px-1 py-px text-[10px] text-ink-3">停用</span>}
                        </Td>
                        <Td>
                          {item.running
                            ? <span className="text-xs text-ok">运行中</span>
                            : <span className="text-xs text-ink-3">未运行</span>}
                        </Td>
                        <Td className="max-w-56 truncate text-ink-2">
                          {item.remark === ""
                            ? "—"
                            : item.remark}
                        </Td>
                        <Td className="num whitespace-nowrap text-xs text-ink-3">
                          {item.createdAt !== null
                            ? formatDateTime(item.createdAt)
                            : "—"}
                        </Td>
                        <Td className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton
                              aria-label={`${item.running
                                ? "停止"
                                : "启动"}任务 ${item.typeName}`}
                              onClick={() => control.mutate({ typeName: item.typeName, start: !item.running })}
                              disabled={!writable || control.isPending}
                              className="h-8 w-8"
                            >
                              {item.running
                                ? <CircleStop className="size-4" aria-hidden="true" />
                                : <Play className="size-4" aria-hidden="true" />}
                            </IconButton>
                            <IconButton
                              aria-label={`编辑任务 ${item.typeName}`}
                              onClick={() => setEditing(item)}
                              disabled={!writable}
                              className="h-8 w-8"
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              aria-label={`删除任务 ${item.typeName}`}
                              onClick={() => setRemoving(item)}
                              disabled={!writable}
                              className="h-8 w-8"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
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

      {creating && (
        <TaskFormDialog mode="create" onClose={() => setCreating(false)} />
      )}
      {editing !== null && (
        <TaskFormDialog mode="edit" initial={editing} onClose={() => setEditing(null)} />
      )}
      {removing !== null && (
        <DeleteDialog task={removing} onClose={() => setRemoving(null)} />
      )}
    </div>
  )
}

function Th({ children, className = "" }: { readonly children: React.ReactNode, readonly className?: string }) {
  return <th scope="col" className={`whitespace-nowrap px-3 py-2 font-normal ${className}`}>{children}</th>
}

function Td({ children, className = "" }: { readonly children: React.ReactNode, readonly className?: string }) {
  return <td className={`px-3 py-2 align-top ${className}`}>{children}</td>
}

interface TaskFormDialogProps {
  readonly mode: "create" | "edit"
  readonly initial?: TaskRecord
  readonly onClose: () => void
}

/** cron 只在前端做「字段数」这一层校验（后端同口径，且它会再校验一次） */
function cronFieldCount(spec: string): number {
  return spec.trim() === ""
    ? 0
    : spec.trim().split(/\s+/).length
}

function TaskFormDialog({ mode, initial, onClose }: TaskFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreateTask()
  const update = useUpdateTask()
  const mutation = mode === "create"
    ? create
    : update

  const [typeName, setTypeName] = useState(initial?.typeName ?? "")
  const [kind, setKind] = useState<TaskKind>(() => {
    const current = initial?.kind
    return KIND_OPTIONS.find(option => option.value === current)?.value ?? "PERIODIC"
  })
  const [cronSpec, setCronSpec] = useState(initial?.cronSpec ?? "")
  const [taskPayload, setTaskPayload] = useState(initial?.taskPayload ?? "")
  const [taskOptions, setTaskOptions] = useState(initial?.taskOptions ?? "")
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const nameError = typeName.trim() === ""
    ? "类型名必填（它同时是后端主键 id，创建后不可改）"
    : null
  const cronError = kind !== "PERIODIC"
    ? null
    : cronFieldCount(cronSpec) !== 5
      ? `cron 必须是 5 字段（分 时 日 月 周），当前 ${formatInt(cronFieldCount(cronSpec))} 个`
      : null
  const invalid = nameError !== null || cronError !== null

  function submit(): void {
    setTouched(true)
    if (invalid) {
      return
    }
    const draft: TaskDraft = {
      typeName: typeName.trim(),
      kind,
      cronSpec: cronSpec.trim(),
      taskPayload: taskPayload.trim(),
      taskOptions: taskOptions.trim(),
      remark: remark.trim(),
      enabled
    }
    const done = { onSuccess: onClose }
    if (mode === "create") {
      create.mutate(draft, done)
    } else {
      update.mutate({ typeName: initial?.typeName ?? typeName.trim(), draft }, done)
    }
  }

  const title = mode === "create"
    ? "新建任务"
    : "编辑任务"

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
        className="flex max-h-[85vh] flex-col gap-4 overflow-auto p-6"
      >
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">{title}</h2>

        <TextField
          label="类型名"
          value={typeName}
          onChange={setTypeName}
          error={touched
            ? nameError
            : null}
          autoFocus={mode === "create"}
        />
        {mode === "create"
          ? <p className="-mt-2 text-xs text-ink-3">类型名同时是后端主键 id，创建后不可修改。</p>
          : <p className="-mt-2 text-xs text-ink-3">类型名是主键，编辑时不可改（改它等于新建一条）。</p>}

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-ink-2">类型</legend>
          <div className="flex flex-wrap gap-2">
            {KIND_OPTIONS.map(option => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-center gap-2 border px-2.5 py-1.5 text-xs ${kind === option.value
                  ? "border-amber text-ink"
                  : "border-line-strong text-ink-2"}`}
              >
                <input
                  type="radio"
                  name={`${formId}-kind`}
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => setKind(option.value)}
                  className="accent-amber"
                />
                {option.label}
                <span className="text-ink-3">{option.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === "PERIODIC" && (
          <TextField
            label="cron 表达式"
            value={cronSpec}
            onChange={setCronSpec}
            error={touched
              ? cronError
              : null}
          />
        )}
        {kind === "PERIODIC" && (
          <p className="-mt-2 text-xs text-ink-3">5 字段：分 时 日 月 周（如 0 3 * * * 表示每天 3 点）。6 字段（含秒）会被后端拒绝。</p>
        )}

        <TextField label="任务负载（JSON，可空）" value={taskPayload} onChange={setTaskPayload} />
        <TextField label="任务选项（JSON，可空）" value={taskOptions} onChange={setTaskOptions} />
        <TextField label="说明" value={remark} onChange={setRemark} />

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={event => setEnabled(event.target.checked)}
            className="accent-amber"
          />
          启用
          <span className="text-xs text-ink-3">
            （批量「启动全部」只启这里勾选的任务；更新时该值每次都会被覆盖写入）
          </span>
        </label>

        {mutation.error !== null && (
          <p role="alert" className="text-sm text-alert">{mutation.error.message}</p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" type="button" onClick={onClose} disabled={mutation.isPending}>取消</Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending
              ? "保存中…"
              : "保存"}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

interface DeleteDialogProps {
  readonly task: TaskRecord
  readonly onClose: () => void
}

function DeleteDialog({ task, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteTask()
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
        <h2 id={titleId} className="font-display text-base font-semibold">删除任务</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="num text-ink">{task.typeName}</span>
          ？
        </p>
        <p className="text-xs text-ink-3">
          后端会先停止它（如果正在运行）再删除定义；调度器不可用时停止是幂等 no-op，不影响删除。
        </p>
        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{remove.error.message}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            onClick={() => remove.mutate(task.typeName, { onSuccess: onClose })}
            disabled={remove.isPending}
          >
            {remove.isPending
              ? "删除中…"
              : "删除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
