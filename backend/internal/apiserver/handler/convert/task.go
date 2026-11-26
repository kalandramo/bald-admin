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
		Id: m.ID, TypeName: m.TypeName, Type: m.Type,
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
