// Package gin 提供任务调度域的 HTTP service 实现。
package gin

// task.go 任务调度 REST service 实现（接口由 gen domain 从 task.proto 派生，
// 见 task.bind.gen.go）。迁移前是手写 RegisterTask，现在只保留一个 service
// 实现：ctx 取 tenant、biz 调用、mapTaskErr（503/404/409/400 reason 保形）+ PB 响应。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/authn"

	taskv1 "github.com/kalandramo/bald-admin/api/gen/go/task/v1"
	taskbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/task"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// taskService 实现 TaskService REST 接口。
type taskService struct{ biz *taskbiz.Biz }

func NewTaskService(biz *taskbiz.Biz) *taskService { return &taskService{biz: biz} }

// taskTenantFromCtx 取租户 ID（服务端 ctx 注入，防客户端伪造）。
func taskTenantFromCtx(ctx context.Context) string {
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		return claims.TenantID
	}
	return ""
}

// reqTask 把平铺 create 请求还原为 biz Task。
func reqTask(req *taskv1.CreateTaskRequest) taskbiz.Task {
	return taskbiz.Task{
		ID: req.GetId(), TypeName: req.GetTypeName(), Type: convert.TaskTypeFromPB(req.GetType()),
		CronSpec: req.GetCronSpec(), TaskPayload: req.GetTaskPayload(),
		Enable: req.GetEnable(), TaskOptions: req.GetTaskOptions(),
		Remark: req.GetRemark(), Running: req.GetRunning(),
	}
}

// updateTask 把平铺 update 请求还原为 biz Task（type_name 走 path，body 也带同名字段）。
//
// `Type` 不进这里：biz.UpdateTask 根本不读它（类型不可改），此前填进去的是死字段。
// 保持不填，避免「请求里带了 type 就以为能改」的误读。
func updateTask(req *taskv1.UpdateTaskRequest) taskbiz.Task {
	return taskbiz.Task{
		ID: req.GetId(), TypeName: req.GetTypeName(),
		CronSpec: req.GetCronSpec(), TaskPayload: req.GetTaskPayload(),
		Enable: req.GetEnable(), TaskOptions: req.GetTaskOptions(),
		Remark: req.GetRemark(), Running: req.GetRunning(),
	}
}

func (s *taskService) CreateTask(ctx context.Context, req *taskv1.CreateTaskRequest) (*taskv1.CreateTaskResponse, error) {
	res, err := s.biz.CreateTask(ctx, taskTenantFromCtx(ctx), reqTask(req))
	if err != nil {
		return nil, mapTaskErr(err)
	}
	return convert.CreateTaskResponse(res), nil
}

func (s *taskService) ListTasks(ctx context.Context, _ *taskv1.ListTasksRequest) (*taskv1.ListTasksResponse, error) {
	items, err := s.biz.ListTasks(ctx, taskTenantFromCtx(ctx))
	if err != nil {
		return nil, mapTaskErr(err)
	}
	out := make([]*taskv1.Task, 0, len(items))
	for i := range items {
		out = append(out, convert.TaskToPB(&items[i]))
	}
	return &taskv1.ListTasksResponse{Items: out}, nil
}

func (s *taskService) CountTasks(ctx context.Context, _ *taskv1.CountTasksRequest) (*taskv1.CountTasksResponse, error) {
	n, err := s.biz.CountTasks(ctx, taskTenantFromCtx(ctx))
	if err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.CountTasksResponse{Total: uint32(n)}, nil
}

func (s *taskService) ListTaskTypeNames(ctx context.Context, _ *taskv1.ListTaskTypeNamesRequest) (*taskv1.ListTaskTypeNamesResponse, error) {
	return &taskv1.ListTaskTypeNamesResponse{TypeNames: s.biz.ListTaskTypeNames(ctx)}, nil
}

func (s *taskService) StartAllTasks(ctx context.Context, _ *taskv1.StartAllTasksRequest) (*taskv1.StartAllTasksResponse, error) {
	n, err := s.biz.StartAllTasks(ctx)
	if err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.StartAllTasksResponse{Started: uint32(n)}, nil
}

func (s *taskService) StopAllTasks(ctx context.Context, _ *taskv1.StopAllTasksRequest) (*taskv1.StopAllTasksResponse, error) {
	s.biz.StopAllTasks(ctx)
	return &taskv1.StopAllTasksResponse{Message: "stopped"}, nil
}

func (s *taskService) RestartAllTasks(ctx context.Context, _ *taskv1.RestartAllTasksRequest) (*taskv1.RestartAllTasksResponse, error) {
	n, err := s.biz.RestartAllTasks(ctx)
	if err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.RestartAllTasksResponse{Restarted: uint32(n)}, nil
}

func (s *taskService) GetTask(ctx context.Context, req *taskv1.GetTaskRequest) (*taskv1.GetTaskResponse, error) {
	res, err := s.biz.GetTask(ctx, req.GetTypeName())
	if err != nil {
		return nil, mapTaskErr(err)
	}
	return convert.GetTaskResponse(res), nil
}

func (s *taskService) UpdateTask(ctx context.Context, req *taskv1.UpdateTaskRequest) (*taskv1.UpdateTaskResponse, error) {
	if err := s.biz.UpdateTask(ctx, req.GetTypeName(), updateTask(req)); err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.UpdateTaskResponse{Message: "updated"}, nil
}

func (s *taskService) DeleteTask(ctx context.Context, req *taskv1.DeleteTaskRequest) (*taskv1.DeleteTaskResponse, error) {
	if err := s.biz.DeleteTask(ctx, req.GetTypeName()); err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.DeleteTaskResponse{Message: "deleted"}, nil
}

func (s *taskService) ControlTask(ctx context.Context, req *taskv1.ControlTaskRequest) (*taskv1.ControlTaskResponse, error) {
	if err := s.biz.ControlTask(ctx, req.GetTypeName(), req.GetStart()); err != nil {
		return nil, mapTaskErr(err)
	}
	return &taskv1.ControlTaskResponse{Message: "ok"}, nil
}

// mapTaskErr 映射任务域 biz 错误为固定 reason（D6：与迁移前 writeTaskErr 逐字一致）。
func mapTaskErr(err error) error {
	switch {
	case errors.Is(err, taskbiz.ErrNoScheduler):
		return berrors.Unavailable("task/scheduler_unavailable").WithMessage("%s", err)
	case errors.Is(err, taskbiz.ErrNotFound):
		return berrors.NotFound("task/not_found").WithMessage("%s", err)
	case errors.Is(err, taskbiz.ErrConflict):
		return berrors.AlreadyExists("task/conflict").WithMessage("%s", err)
	case errors.Is(err, taskbiz.ErrValidation):
		return berrors.BadRequest("task/invalid_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
