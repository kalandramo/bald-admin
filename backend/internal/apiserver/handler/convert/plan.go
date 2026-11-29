package convert

// plan.go 套餐三件套域的 biz DTO → proto 投影。
// Create/Get response 逐字保留迁移前 `c.JSON(res)` 顶层直出 DTO 的形状（无包裹）。

import (
	planv1 "github.com/kalandramo/bald-admin/api/gen/go/plan/v1"
	planbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/plan"
)

// PlanToPB planbiz.Plan → proto Plan。
func PlanToPB(m *planbiz.Plan) *planv1.Plan {
	if m == nil {
		return nil
	}
	return &planv1.Plan{
		Id: m.ID, Name: m.Name, Version: m.Version,
		ExpiryPolicy: m.ExpiryPolicy, DataRetentionDays: m.DataRetentionDays,
		Status: m.Status, Remark: m.Remark,
	}
}

// ModuleToPB planbiz.Module → proto Module。
func ModuleToPB(m *planbiz.Module) *planv1.Module {
	if m == nil {
		return nil
	}
	return &planv1.Module{Id: m.ID, PlanId: m.PlanID, Module: m.Module}
}

// QuotaToPB planbiz.Quota → proto Quota（quota_value 保 uint64）。
func QuotaToPB(m *planbiz.Quota) *planv1.Quota {
	if m == nil {
		return nil
	}
	return &planv1.Quota{
		Id: m.ID, PlanId: m.PlanID,
		QuotaType: m.QuotaType, QuotaValue: m.QuotaValue,
	}
}

// CreatePlanResponse 构造创建响应（平铺 Plan 字段）。
func CreatePlanResponse(m *planbiz.Plan) *planv1.CreatePlanResponse {
	if m == nil {
		return &planv1.CreatePlanResponse{}
	}
	return &planv1.CreatePlanResponse{
		Id: m.ID, Name: m.Name, Version: m.Version,
		ExpiryPolicy: m.ExpiryPolicy, DataRetentionDays: m.DataRetentionDays,
		Status: m.Status, Remark: m.Remark,
	}
}

// GetPlanResponse 构造查询响应（平铺 Plan 字段）。
func GetPlanResponse(m *planbiz.Plan) *planv1.GetPlanResponse {
	if m == nil {
		return &planv1.GetPlanResponse{}
	}
	return &planv1.GetPlanResponse{
		Id: m.ID, Name: m.Name, Version: m.Version,
		ExpiryPolicy: m.ExpiryPolicy, DataRetentionDays: m.DataRetentionDays,
		Status: m.Status, Remark: m.Remark,
	}
}

// CreateModuleResponse 构造创建响应（平铺 Module 字段）。
func CreateModuleResponse(m *planbiz.Module) *planv1.CreateModuleResponse {
	if m == nil {
		return &planv1.CreateModuleResponse{}
	}
	return &planv1.CreateModuleResponse{Id: m.ID, PlanId: m.PlanID, Module: m.Module}
}

// GetModuleResponse 构造查询响应（平铺 Module 字段）。
func GetModuleResponse(m *planbiz.Module) *planv1.GetModuleResponse {
	if m == nil {
		return &planv1.GetModuleResponse{}
	}
	return &planv1.GetModuleResponse{Id: m.ID, PlanId: m.PlanID, Module: m.Module}
}

// CreateQuotaResponse 构造创建响应（平铺 Quota 字段）。
func CreateQuotaResponse(m *planbiz.Quota) *planv1.CreateQuotaResponse {
	if m == nil {
		return &planv1.CreateQuotaResponse{}
	}
	return &planv1.CreateQuotaResponse{
		Id: m.ID, PlanId: m.PlanID,
		QuotaType: m.QuotaType, QuotaValue: m.QuotaValue,
	}
}
