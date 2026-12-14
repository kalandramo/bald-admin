import type { TaskActionOutcome, TaskKind, TaskList, TaskRecord } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  taskServiceControlTask,
  taskServiceCreateTask,
  taskServiceDeleteTask,
  taskServiceListTasks,
  taskServiceListTaskTypeNames,
  taskServiceRestartAllTasks,
  taskServiceStartAllTasks,
  taskServiceStopAllTasks,
  taskServiceUpdateTask
} from "@/api/generated/hooks/task-service"
import {
  TaskServiceControlTaskResponse,
  TaskServiceCreateTaskResponse,
  TaskServiceDeleteTaskResponse,
  TaskServiceListTaskTypeNamesResponse,
  TaskServiceUpdateTaskResponse
} from "@/api/generated/zod/task-service.zod"
import { toTaskActionOutcome, toTaskList, toTaskRecord } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 任务管理的数据层。
 *
 * 与前面几页最大的不同：这一页管的是**运维动作**，不是纯 CRUD。
 *
 *   - `running` 是后端**进程内**状态（Biz.running 是内存 map，重启即 false），
 *     数据库里没有这一列。所以「未运行」不等于「已停用」——enable 才是停用。
 *   - 启停需要调度器。后端没有调度器时 `StartTask` 返回 ErrNoScheduler → HTTP 503
 *     （berrors.Unavailable，reason = task/scheduler_unavailable）。这是可诊断的
 *     失败，页面把 503 的文案原样透出，而不是把它显示成「操作成功」。
 *   - `GET /v1/tasks/types` 在无调度器时返回**空列表**（不是错误）——它回答的是
 *     「哪些类型有处理器」，空即「本进程没有注册任何处理器」。页面必须这样解释，
 *     否则会被读成「系统里没有任务类型」。
 *   - `PUT` 的 enable 是**无条件覆盖**（不是 set 位），所以表单每次提交都必须带上
 *     完整 enable 值；省略等于「设为 false」。页面因此总是提交勾选框的当前值。
 */
export const TASKS_QUERY_KEY = ["tasks"] as const
export const TASK_TYPES_QUERY_KEY = ["task-types"] as const

export interface TaskDraft {
  /** type_name：创建时必填且不可改（它同时是后端主键 id） */
  readonly typeName: string
  readonly kind: TaskKind
  /** PERIODIC 必填、必须 5 字段（分 时 日 月 周）；DELAY/WAIT_RESULT 忽略 */
  readonly cronSpec: string
  readonly taskPayload: string
  readonly taskOptions: string
  readonly remark: string
  readonly enabled: boolean
}

export function useTasks() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...TASKS_QUERY_KEY, source],
    queryFn: async (): Promise<TaskList> => {
      if (source === "demo") {
        return toTaskList(getDemoWorld().tasks())
      }
      return toTaskList(await taskServiceListTasks())
    }
  })
}

/**
 * 已注册的处理器类型。演示世界没有调度器，返回空列表——与后端同语义。
 */
export function useTaskTypeNames() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...TASK_TYPES_QUERY_KEY, source],
    queryFn: async (): Promise<readonly string[]> => {
      if (source === "demo") {
        return getDemoWorld().taskTypeNames().type_names ?? []
      }
      const wire = await taskServiceListTaskTypeNames()
      return TaskServiceListTaskTypeNamesResponse.parse(wire).type_names ?? []
    }
  })
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: TaskDraft): Promise<TaskRecord> => {
      const wire = await taskServiceCreateTask({
        type_name: draft.typeName,
        type: draft.kind,
        cron_spec: draft.kind === "PERIODIC"
          ? draft.cronSpec
          : "",
        task_payload: draft.taskPayload,
        task_options: draft.taskOptions,
        remark: draft.remark,
        enable: draft.enabled
      })
      const parsed = TaskServiceCreateTaskResponse.parse(wire)
      if (parsed.type_name === undefined) {
        throw new Error("接口返回与契约不符：创建任务未回显 type_name")
      }
      return toTaskRecord({
        id: parsed.id,
        type_name: parsed.type_name,
        type: parsed.type,
        cron_spec: parsed.cron_spec,
        task_payload: parsed.task_payload,
        enable: parsed.enable,
        task_options: parsed.task_options,
        remark: parsed.remark,
        running: parsed.running,
        created_at: parsed.created_at
      })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY })
  })
}

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ typeName, draft }: { readonly typeName: string, readonly draft: TaskDraft }): Promise<void> => {
      const wire = await taskServiceUpdateTask({ typeName }, {
        type_name: draft.typeName,
        // 空串 = 「不改」（后端按非空判断），所以只发有值的字段。
        cron_spec: draft.kind === "PERIODIC"
          ? draft.cronSpec
          : "",
        task_payload: draft.taskPayload,
        remark: draft.remark,
        // enable 是无条件覆盖：必须每次都发，省略即「设为 false」。
        enable: draft.enabled
      })
      TaskServiceUpdateTaskResponse.parse(wire)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY })
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (typeName: string): Promise<void> => {
      const wire = await taskServiceDeleteTask({ typeName })
      TaskServiceDeleteTaskResponse.parse(wire)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY })
  })
}

/**
 * 单个任务启停。start=true 走 StartTask（需要调度器，否则 503）。
 */
export function useControlTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ typeName, start }: { readonly typeName: string, readonly start: boolean }): Promise<void> => {
      const wire = await taskServiceControlTask({ typeName }, { start })
      TaskServiceControlTaskResponse.parse(wire)
    },
    // 运行态是服务端进程内的，客户端只能重取（不做乐观更新——猜错会误导人）
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY })
  })
}

/** 批量：启动全部启用任务 / 停止全部运行中任务 / 重启（先停后启） */
export function useBulkTaskAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: "start" | "stop" | "restart"): Promise<TaskActionOutcome> => {
      switch (action) {
        case "start":
          return toTaskActionOutcome(await taskServiceStartAllTasks(), "start")
        case "stop":
          return toTaskActionOutcome(await taskServiceStopAllTasks(), "stop")
        default:
          return toTaskActionOutcome(await taskServiceRestartAllTasks(), "restart")
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY })
  })
}
