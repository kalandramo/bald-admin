package convert

// dashboard.go dashboard 域（纯读聚合）的 biz DTO → proto 转换。
// 与 model.go/org.go 同构：handler/gin 的 service 实现引用本包，不反向 import。

import (
	dashboardv1 "github.com/kalandramo/bald-admin/api/gen/go/dashboard/v1"
	dashbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/dashboard"
)

// OverviewToPB 概览四卡 DTO → proto（计数 int64 → uint32，与 A 类 count 约定一致）。
func OverviewToPB(m *dashbiz.Overview) *dashboardv1.GetOverviewResponse {
	return &dashboardv1.GetOverviewResponse{
		UserCount:           uint32(m.UserCount),
		RoleCount:           uint32(m.RoleCount),
		TodayLoginCount:     uint32(m.TodayLoginCount),
		TodayOperationCount: uint32(m.TodayOperationCount),
	}
}

// TrendPointToPB 趋势点 DTO → proto。
func TrendPointToPB(m dashbiz.TrendPoint) *dashboardv1.TrendPoint {
	return &dashboardv1.TrendPoint{Date: m.Date, Count: uint32(m.Count)}
}

// DistributionItemToPB 分布项 DTO → proto。
func DistributionItemToPB(m dashbiz.DistributionItem) *dashboardv1.DistributionItem {
	return &dashboardv1.DistributionItem{Label: m.Label, Count: uint32(m.Count)}
}
