// Package gin 提供套餐三件套的 HTTP service 实现。
package gin

// plan.go 套餐三件套 REST service 实现（接口由 gen domain 从 plan.proto 派生，
// 见 plan.bind.gen.go）。迁移前是手写 RegisterPlan，现在只保留三个 service
// 实现：ctx 取 tenant、biz 调用、mapPlanErr（逐域 reason 保形）+ PB 响应。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/authn"

	planv1 "github.com/kalandramo/bald-admin/api/gen/go/plan/v1"
	planbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/plan"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// planService / planModuleService / planQuotaService 实现三个 REST 接口。
type planService struct{ biz *planbiz.Biz }
type planModuleService struct{ biz *planbiz.Biz }
type planQuotaService struct{ biz *planbiz.Biz }

func NewPlanService(biz *planbiz.Biz) *planService             { return &planService{biz: biz} }
func NewPlanModuleService(biz *planbiz.Biz) *planModuleService { return &planModuleService{biz: biz} }
func NewPlanQuotaService(biz *planbiz.Biz) *planQuotaService   { return &planQuotaService{biz: biz} }

// planTenantFromCtx 取租户 ID（服务端 ctx 注入，防客户端伪造）。
func planTenantFromCtx(ctx context.Context) string {
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		return claims.TenantID
	}
	return ""
}

// reqPlan 把平铺 create 请求还原为 biz Plan（proto 无内嵌语法）。
func reqPlan(req *planv1.CreatePlanRequest) planbiz.Plan {
	return planbiz.Plan{
		Name: req.GetName(), Version: req.GetVersion(),
		ExpiryPolicy: req.GetExpiryPolicy(), DataRetentionDays: req.GetDataRetentionDays(),
		Status: req.GetStatus(), Remark: req.GetRemark(),
	}
}

// updatePlan 把平铺 update 请求还原为 biz Plan。
func updatePlan(req *planv1.UpdatePlanRequest) planbiz.Plan {
	return planbiz.Plan{
		Name: req.GetName(), Version: req.GetVersion(),
		ExpiryPolicy: req.GetExpiryPolicy(), DataRetentionDays: req.GetDataRetentionDays(),
		Status: req.GetStatus(), Remark: req.GetRemark(),
	}
}

// ---- PlanService ----

func (s *planService) CreatePlan(ctx context.Context, req *planv1.CreatePlanRequest) (*planv1.CreatePlanResponse, error) {
	res, err := s.biz.CreatePlan(ctx, planTenantFromCtx(ctx), req.GetCode(), reqPlan(req))
	if err != nil {
		return nil, mapPlanErr(err)
	}
	return convert.CreatePlanResponse(res), nil
}

func (s *planService) ListPlans(ctx context.Context, _ *planv1.ListPlansRequest) (*planv1.ListPlansResponse, error) {
	items, err := s.biz.ListPlans(ctx, planTenantFromCtx(ctx))
	if err != nil {
		return nil, mapPlanErr(err)
	}
	out := make([]*planv1.Plan, 0, len(items))
	for i := range items {
		out = append(out, convert.PlanToPB(&items[i]))
	}
	return &planv1.ListPlansResponse{Items: out}, nil
}

func (s *planService) GetPlan(ctx context.Context, req *planv1.GetPlanRequest) (*planv1.GetPlanResponse, error) {
	res, err := s.biz.GetPlan(ctx, req.GetId())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	return convert.GetPlanResponse(res), nil
}

func (s *planService) UpdatePlan(ctx context.Context, req *planv1.UpdatePlanRequest) (*planv1.UpdatePlanResponse, error) {
	if err := s.biz.UpdatePlan(ctx, req.GetId(), updatePlan(req)); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.UpdatePlanResponse{Message: "updated"}, nil
}

func (s *planService) DeletePlan(ctx context.Context, req *planv1.DeletePlanRequest) (*planv1.DeletePlanResponse, error) {
	if err := s.biz.DeletePlan(ctx, req.GetId()); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.DeletePlanResponse{Message: "deleted"}, nil
}

// ---- PlanModuleService ----

func (s *planModuleService) CreateModule(ctx context.Context, req *planv1.CreateModuleRequest) (*planv1.CreateModuleResponse, error) {
	res, err := s.biz.CreateModule(ctx, planTenantFromCtx(ctx), req.GetPlanId(), req.GetModule())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	return convert.CreateModuleResponse(res), nil
}

func (s *planModuleService) ListModules(ctx context.Context, req *planv1.ListModulesRequest) (*planv1.ListModulesResponse, error) {
	items, err := s.biz.ListModules(ctx, req.GetPlanId())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	out := make([]*planv1.Module, 0, len(items))
	for i := range items {
		out = append(out, convert.ModuleToPB(&items[i]))
	}
	return &planv1.ListModulesResponse{Items: out}, nil
}

func (s *planModuleService) GetModule(ctx context.Context, req *planv1.GetModuleRequest) (*planv1.GetModuleResponse, error) {
	res, err := s.biz.GetModule(ctx, req.GetId())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	return convert.GetModuleResponse(res), nil
}

func (s *planModuleService) UpdateModule(ctx context.Context, req *planv1.UpdateModuleRequest) (*planv1.UpdateModuleResponse, error) {
	if err := s.biz.UpdateModule(ctx, req.GetId(), req.GetModule()); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.UpdateModuleResponse{Message: "updated"}, nil
}

func (s *planModuleService) DeleteModule(ctx context.Context, req *planv1.DeleteModuleRequest) (*planv1.DeleteModuleResponse, error) {
	if err := s.biz.DeleteModule(ctx, req.GetId()); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.DeleteModuleResponse{Message: "deleted"}, nil
}

// ---- PlanQuotaService ----

func (s *planQuotaService) CreateQuota(ctx context.Context, req *planv1.CreateQuotaRequest) (*planv1.CreateQuotaResponse, error) {
	res, err := s.biz.CreateQuota(ctx, planTenantFromCtx(ctx), req.GetPlanId(), req.GetQuotaType(), req.GetQuotaValue())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	return convert.CreateQuotaResponse(res), nil
}

func (s *planQuotaService) ListQuotas(ctx context.Context, req *planv1.ListQuotasRequest) (*planv1.ListQuotasResponse, error) {
	items, err := s.biz.ListQuotas(ctx, req.GetPlanId())
	if err != nil {
		return nil, mapPlanErr(err)
	}
	out := make([]*planv1.Quota, 0, len(items))
	for i := range items {
		out = append(out, convert.QuotaToPB(&items[i]))
	}
	return &planv1.ListQuotasResponse{Items: out}, nil
}

func (s *planQuotaService) UpdateQuota(ctx context.Context, req *planv1.UpdateQuotaRequest) (*planv1.UpdateQuotaResponse, error) {
	// id 走 path 注解；quota_value 走 body 平铺字段。
	if err := s.biz.UpdateQuota(ctx, req.GetId(), req.GetQuotaValue()); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.UpdateQuotaResponse{Message: "updated"}, nil
}

func (s *planQuotaService) DeleteQuota(ctx context.Context, req *planv1.DeleteQuotaRequest) (*planv1.DeleteQuotaResponse, error) {
	if err := s.biz.DeleteQuota(ctx, req.GetId()); err != nil {
		return nil, mapPlanErr(err)
	}
	return &planv1.DeleteQuotaResponse{Message: "deleted"}, nil
}

// mapPlanErr 映射套餐域 biz 错误为固定 reason（D6：与迁移前 writePlanErr 逐字一致）。
func mapPlanErr(err error) error {
	switch {
	case errors.Is(err, planbiz.ErrNotFound):
		return berrors.NotFound("plan/not_found").WithMessage("%s", err)
	case errors.Is(err, planbiz.ErrConflict):
		return berrors.AlreadyExists("plan/conflict").WithMessage("%s", err)
	case errors.Is(err, planbiz.ErrValidation):
		return berrors.BadRequest("plan/invalid_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
