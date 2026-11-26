// Package gin 提供权限组与策略评估日志的 HTTP service 实现。
package gin

// permgroup.go 权限组 + 策略评估日志 REST service 实现（接口由 gen domain
// 从 permgroup.proto 派生，见 permgroup.bind.gen.go）。迁移前是手写
// RegisterPermGroup，现在只保留两个 service 实现：ctx 取 tenant、biz 调用、
// mapPGErr（逐域 reason 保形）+ PB 响应。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/authn"

	permgroupv1 "github.com/kalandramo/bald-admin/api/gen/go/permgroup/v1"
	pgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/permgroup"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// permissionGroupService 实现 PermissionGroupService REST 接口。
type permissionGroupService struct {
	biz *pgbiz.Biz
}

// NewPermissionGroupService 构造权限组 REST service。
func NewPermissionGroupService(biz *pgbiz.Biz) *permissionGroupService {
	return &permissionGroupService{biz: biz}
}

// policyEvalLogService 实现 PolicyEvaluationLogService REST 接口。
type policyEvalLogService struct {
	biz *pgbiz.Biz
}

// NewPolicyEvaluationLogService 构造策略评估日志 REST service。
func NewPolicyEvaluationLogService(biz *pgbiz.Biz) *policyEvalLogService {
	return &policyEvalLogService{biz: biz}
}

// permgroupTenantFromCtx 取租户 ID（服务端 ctx 注入，防客户端伪造）。
func permgroupTenantFromCtx(ctx context.Context) string {
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		return claims.TenantID
	}
	return ""
}

// reqGroup 把平铺的 create/update 请求字段还原为 biz Group（proto 无内嵌语法，
// 迁移前匿名内嵌结构体的字段被逐字段展开，这里还原）。
func reqGroup(req *permgroupv1.CreatePermissionGroupRequest) pgbiz.Group {
	return pgbiz.Group{
		Name: req.GetName(), Path: req.GetPath(), Module: req.GetModule(),
		ParentID: req.GetParentId(), Status: req.GetStatus(),
		SortOrder: req.GetSortOrder(), Remark: req.GetRemark(),
	}
}

// updateGroup 把平铺的 update 请求字段还原为 biz Group。
func updateGroup(req *permgroupv1.UpdatePermissionGroupRequest) pgbiz.Group {
	return pgbiz.Group{
		Name: req.GetName(), Path: req.GetPath(), Module: req.GetModule(),
		ParentID: req.GetParentId(), Status: req.GetStatus(),
		SortOrder: req.GetSortOrder(), Remark: req.GetRemark(),
	}
}

func (s *permissionGroupService) CreatePermissionGroup(ctx context.Context, req *permgroupv1.CreatePermissionGroupRequest) (*permgroupv1.CreatePermissionGroupResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	res, err := s.biz.CreateGroup(ctx, permgroupTenantFromCtx(ctx), req.GetCode(), reqGroup(req))
	if err != nil {
		return nil, mapPGErr(err)
	}
	return convert.CreateGroupResponse(res), nil
}

func (s *permissionGroupService) ListPermissionGroups(ctx context.Context, _ *permgroupv1.ListPermissionGroupsRequest) (*permgroupv1.ListPermissionGroupsResponse, error) {
	items, err := s.biz.ListGroupTree(ctx, permgroupTenantFromCtx(ctx))
	if err != nil {
		return nil, mapPGErr(err)
	}
	out := make([]*permgroupv1.Group, 0, len(items))
	for _, m := range items {
		out = append(out, convert.GroupToPB(m))
	}
	return &permgroupv1.ListPermissionGroupsResponse{Items: out}, nil
}

func (s *permissionGroupService) GetPermissionGroup(ctx context.Context, req *permgroupv1.GetPermissionGroupRequest) (*permgroupv1.GetPermissionGroupResponse, error) {
	res, err := s.biz.GetGroup(ctx, req.GetId())
	if err != nil {
		return nil, mapPGErr(err)
	}
	return convert.GetGroupResponse(res), nil
}

func (s *permissionGroupService) UpdatePermissionGroup(ctx context.Context, req *permgroupv1.UpdatePermissionGroupRequest) (*permgroupv1.UpdatePermissionGroupResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	if err := s.biz.UpdateGroup(ctx, req.GetId(), updateGroup(req)); err != nil {
		return nil, mapPGErr(err)
	}
	return &permgroupv1.UpdatePermissionGroupResponse{Message: "updated"}, nil
}

func (s *permissionGroupService) DeletePermissionGroup(ctx context.Context, req *permgroupv1.DeletePermissionGroupRequest) (*permgroupv1.DeletePermissionGroupResponse, error) {
	if err := s.biz.DeleteGroup(ctx, req.GetId()); err != nil {
		return nil, mapPGErr(err)
	}
	return &permgroupv1.DeletePermissionGroupResponse{Message: "deleted"}, nil
}

func (s *policyEvalLogService) ListPolicyEvaluationLogs(ctx context.Context, _ *permgroupv1.ListPolicyEvaluationLogsRequest) (*permgroupv1.ListPolicyEvaluationLogsResponse, error) {
	items, err := s.biz.ListEvalLogs(ctx, permgroupTenantFromCtx(ctx))
	if err != nil {
		return nil, mapPGErr(err)
	}
	out := make([]*permgroupv1.EvalLog, 0, len(items))
	for i := range items {
		out = append(out, convert.EvalLogToPB(&items[i]))
	}
	return &permgroupv1.ListPolicyEvaluationLogsResponse{Items: out}, nil
}

func (s *policyEvalLogService) GetPolicyEvaluationLog(ctx context.Context, req *permgroupv1.GetPolicyEvaluationLogRequest) (*permgroupv1.GetPolicyEvaluationLogResponse, error) {
	res, err := s.biz.GetEvalLog(ctx, req.GetId())
	if err != nil {
		return nil, mapPGErr(err)
	}
	return convert.GetEvalLogResponse(res), nil
}

// mapPGErr 映射权限组域 biz 错误为固定 reason（D6：前端程序化消费契约，
// 与迁移前 writePGErr 逐字一致）。不污染全局 mapBizErr。
func mapPGErr(err error) error {
	switch {
	case errors.Is(err, pgbiz.ErrNotFound):
		return berrors.NotFound("permission-group/not_found").WithMessage("%s", err)
	case errors.Is(err, pgbiz.ErrConflict):
		return berrors.AlreadyExists("permission-group/conflict").WithMessage("%s", err)
	case errors.Is(err, pgbiz.ErrValidation):
		return berrors.BadRequest("permission-group/invalid_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
