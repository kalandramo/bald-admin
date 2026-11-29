package gin

// tenant.go 租户管理 REST service 实现（接口由 gen domain 从 tenant.proto
// 派生，见 tenant.bind.gen.go）。REST 路径用单数段（/v1/tenant），与 gRPC
// DefaultGRPCObject("TenantService/...")="tenant" 同源——casbin 策略单写即
// 覆盖双协议。路由/绑定/编解码归生成物，本文件只做校验 + biz 调用 + 响应构造。

import (
	"context"

	tenantv1 "github.com/kalandramo/bald-admin/api/gen/go/tenant/v1"
	tenantbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/tenant"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// tenantService 实现 TenantService REST 接口。
type tenantService struct {
	biz *tenantbiz.Biz
}

// NewTenantService 构造 tenant 域 REST service 实现。
func NewTenantService(biz *tenantbiz.Biz) *tenantService {
	return &tenantService{biz: biz}
}

func (s *tenantService) ListTenants(ctx context.Context, _ *tenantv1.ListTenantsRequest) (*tenantv1.ListTenantsResponse, error) {
	ts, err := s.biz.List(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*tenantv1.Tenant, 0, len(ts))
	for _, t := range ts {
		items = append(items, convert.TenantToPB(t))
	}
	return &tenantv1.ListTenantsResponse{Items: items, Total: uint32(len(items))}, nil
}

func (s *tenantService) GetTenant(ctx context.Context, req *tenantv1.GetTenantRequest) (*tenantv1.GetTenantResponse, error) {
	t, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &tenantv1.GetTenantResponse{Tenant: convert.TenantToPB(t)}, nil
}

func (s *tenantService) CreateTenant(ctx context.Context, req *tenantv1.CreateTenantRequest) (*tenantv1.CreateTenantResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	t, err := s.biz.Create(ctx, req.GetId(), req.GetName(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 编码冲突→409、内部→500
	}
	return &tenantv1.CreateTenantResponse{Tenant: convert.TenantToPB(t)}, nil
}

func (s *tenantService) UpdateTenant(ctx context.Context, req *tenantv1.UpdateTenantRequest) (*tenantv1.UpdateTenantResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	// STATUS_UNSPECIFIED 表示「不改」，映射为空串交给 biz 跳过校验。
	status := ""
	if req.GetStatus() != tenantv1.Tenant_STATUS_UNSPECIFIED {
		status = req.GetStatus().String()
	}
	t, err := s.biz.Update(ctx, req.GetId(), req.GetName(), status, req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &tenantv1.UpdateTenantResponse{Tenant: convert.TenantToPB(t)}, nil
}

func (s *tenantService) DeleteTenant(ctx context.Context, req *tenantv1.DeleteTenantRequest) (*tenantv1.DeleteTenantResponse, error) {
	ok, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // platform 保护→400、NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("tenant/not_found", "tenant not found")
	}
	return &tenantv1.DeleteTenantResponse{Deleted: req.GetId()}, nil
}
