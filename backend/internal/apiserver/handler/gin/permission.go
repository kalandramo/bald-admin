package gin

// permission.go 权限管理 REST service 实现：权限点注册表 + 角色策略数据化
// 管理（接口由 gen domain 从 permission.proto 派生，见 permission.bind.gen.go）。
// REST 路径用单数段（/v1/permission），与 gRPC
// DefaultGRPCObject("PermissionService/...")="permission" 同源——策略单写。

import (
	"context"

	permissionv1 "github.com/kalandramo/bald-admin/api/gen/go/permission/v1"
	permissionbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/permission"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// permissionService 实现 PermissionService REST 接口。
type permissionService struct {
	biz *permissionbiz.Biz
}

// NewPermissionService 构造 permission 域 REST service 实现。
func NewPermissionService(biz *permissionbiz.Biz) *permissionService {
	return &permissionService{biz: biz}
}

// ---- 权限点注册表 ----

func (s *permissionService) ListPermissions(ctx context.Context, _ *permissionv1.ListPermissionsRequest) (*permissionv1.ListPermissionsResponse, error) {
	ps, err := s.biz.ListPermissions(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*permissionv1.Permission, 0, len(ps))
	for _, p := range ps {
		items = append(items, convert.PermissionToPB(p))
	}
	return &permissionv1.ListPermissionsResponse{Items: items, Total: uint32(len(items))}, nil
}

func (s *permissionService) GetPermission(ctx context.Context, req *permissionv1.GetPermissionRequest) (*permissionv1.GetPermissionResponse, error) {
	p, err := s.biz.GetPermission(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &permissionv1.GetPermissionResponse{Permission: convert.PermissionToPB(p)}, nil
}

func (s *permissionService) CreatePermission(ctx context.Context, req *permissionv1.CreatePermissionRequest) (*permissionv1.CreatePermissionResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	p, err := s.biz.CreatePermission(ctx, req.GetId(), req.GetName(), req.GetMenuIds(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	return &permissionv1.CreatePermissionResponse{Permission: convert.PermissionToPB(p)}, nil
}

func (s *permissionService) UpdatePermission(ctx context.Context, req *permissionv1.UpdatePermissionRequest) (*permissionv1.UpdatePermissionResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	p, err := s.biz.UpdatePermission(ctx, req.GetId(),
		req.GetName(), req.GetMenuIds(), req.GetMenuIdsSet(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	return &permissionv1.UpdatePermissionResponse{Permission: convert.PermissionToPB(p)}, nil
}

func (s *permissionService) DeletePermission(ctx context.Context, req *permissionv1.DeletePermissionRequest) (*permissionv1.DeletePermissionResponse, error) {
	ok, err := s.biz.DeletePermission(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("permission/not_found", "permission not found")
	}
	return &permissionv1.DeletePermissionResponse{Deleted: req.GetId()}, nil
}

// ---- 角色策略（casbin p 行数据化管理） ----

func (s *permissionService) ListRolePolicies(ctx context.Context, req *permissionv1.ListRolePoliciesRequest) (*permissionv1.ListRolePoliciesResponse, error) {
	ps, err := s.biz.ListRolePolicies(ctx, req.GetRole())
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*permissionv1.RolePolicy, 0, len(ps))
	for _, p := range ps {
		items = append(items, convert.RolePolicyToPB(p))
	}
	return &permissionv1.ListRolePoliciesResponse{Items: items, Total: uint32(len(items))}, nil
}

func (s *permissionService) CreateRolePolicy(ctx context.Context, req *permissionv1.CreateRolePolicyRequest) (*permissionv1.CreateRolePolicyResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	p, err := s.biz.CreateRolePolicy(ctx, req.GetRole(), req.GetObject(), req.GetAction())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	return &permissionv1.CreateRolePolicyResponse{Policy: convert.RolePolicyToPB(p)}, nil
}

func (s *permissionService) DeleteRolePolicy(ctx context.Context, req *permissionv1.DeleteRolePolicyRequest) (*permissionv1.DeleteRolePolicyResponse, error) {
	ok, err := s.biz.DeleteRolePolicy(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("permission/policy_not_found", "role policy not found")
	}
	return &permissionv1.DeleteRolePolicyResponse{Deleted: req.GetId()}, nil
}
