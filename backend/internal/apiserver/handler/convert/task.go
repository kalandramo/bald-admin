package convert

// task.go 任务调度域的 biz DTO → proto 投影。
// Create/Get response 逐字保留迁移前 `c.JSON(res)` 顶层直出 DTO 的形状（无包裹）。
// Task.CreatedAt 是 Unix 秒（biz 从 model.CreatedAt.Unix() 得来），转 Timestamp（D5）。

import (
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	taskv1 "github.com/kalandramo/bald-admin/api/gen/go/task/v1"
	taskbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/task"
)

// TaskToPB taskbiz.Task → proto Task。
func TaskToPB(m *taskbiz.Task) *taskv1.Task {
	if m == nil {
		return nil
	}
	pb := &taskv1.Task{
		Id: m.ID, TypeName: m.TypeName, Type: TaskTypeToPB(m.Type),
		CronSpec: m.CronSpec, TaskPayload: m.TaskPayload,
		Enable: m.Enable, TaskOptions: m.TaskOptions,
		Remark: m.Remark, Running: m.Running,
	}
	if m.CreatedAt != 0 {
		pb.CreatedAt = timestamppb.New(time.Unix(m.CreatedAt, 0))
	}
	return pb
}

// CreateTaskResponse 构造创建响应（平铺 Task 字段）。
func CreateTaskResponse(m *taskbiz.Task) *taskv1.CreateTaskResponse {
	if m == nil {
		return &taskv1.CreateTaskResponse{}
	}
	pb := TaskToPB(m)
	return &taskv1.CreateTaskResponse{
		Id: pb.Id, TypeName: pb.TypeName, Type: pb.Type,
		CronSpec: pb.CronSpec, TaskPayload: pb.TaskPayload,
		Enable: pb.Enable, TaskOptions: pb.TaskOptions,
		Remark: pb.Remark, Running: pb.Running,
		CreatedAt: pb.CreatedAt,
	}
}

// GetTaskResponse 构造查询响应（平铺 Task 字段）。
func GetTaskResponse(m *taskbiz.Task) *taskv1.GetTaskResponse {
	if m == nil {
		return &taskv1.GetTaskResponse{}
	}
	pb := TaskToPB(m)
	return &taskv1.GetTaskResponse{
		Id: pb.Id, TypeName: pb.TypeName, Type: pb.Type,
		CronSpec: pb.CronSpec, TaskPayload: pb.TaskPayload,
		Enable: pb.Enable, TaskOptions: pb.TaskOptions,
		Remark: pb.Remark, Running: pb.Running,
		CreatedAt: pb.CreatedAt,
	}
}

// TaskTypeToPB 把存储侧的**裸名**（"PERIODIC" / "DELAY" / "WAIT_RESULT"）翻成
// proto 枚举。契约里 TaskType 的值名刻意就是裸名（见 task.proto 的说明），所以
// 直接查 `_value` 表即可命中。
//
// 未知值落 UNSPECIFIED 而不是猜一个：脏数据（历史字符串时代的残留）在响应里
// 表现为「未指定」，前端会显示成未知类型，比编造一个类型更诚实。
func TaskTypeToPB(s string) taskv1.TaskType {
	if s == "" {
		return taskv1.TaskType_TASK_TYPE_UNSPECIFIED
	}
	if v, ok := taskv1.TaskType_value[s]; ok {
		return taskv1.TaskType(v)
	}
	return taskv1.TaskType_TASK_TYPE_UNSPECIFIED
}

// TaskTypeFromPB 是反向：枚举 → 裸名，UNSPECIFIED 归成空串（表示「未提供」）。
//
// **不能直接用 .String()**：UNSPECIFIED 的 String() 是 "TASK_TYPE_UNSPECIFIED"
// 而不是空串，直接落库会把「没有类型」写成一个有名字的值，biz 的
// `unknown task type` 校验文案也会变。
func TaskTypeFromPB(t taskv1.TaskType) string {
	if t == taskv1.TaskType_TASK_TYPE_UNSPECIFIED {
		return ""
	}
	return t.String()
}
