// Package gin 提供 dashboard 域的 HTTP service 实现。
package gin

// dashboard.go 首页分析域 REST service 实现（接口由 gen domain 从
// dashboard.proto 派生，见 dashboard.bind.gen.go）。迁移前是手写 Register*，
// 现在只保留 service 实现：ctx 取 tenant + biz 聚合 + PB 响应。

import (
	"context"

	"github.com/kalandramo/bald/pkg/authn"

	dashboardv1 "github.com/kalandramo/bald-admin/api/gen/go/dashboard/v1"
	dashbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/dashboard"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// dashboardService 实现 DashboardService REST 接口。
type dashboardService struct {
	biz *dashbiz.Biz
}

// NewDashboardService 构造 dashboard 域 REST service 实现。
func NewDashboardService(biz *dashbiz.Biz) *dashboardService {
	return &dashboardService{biz: biz}
}

// dashboardTenantFromCtx 取租户 ID（服务端 ctx 注入，防客户端伪造）。
func dashboardTenantFromCtx(ctx context.Context) string {
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		return claims.TenantID
	}
	return ""
}

func (s *dashboardService) GetOverview(ctx context.Context, _ *dashboardv1.GetOverviewRequest) (*dashboardv1.GetOverviewResponse, error) {
	m, err := s.biz.GetOverview(ctx, dashboardTenantFromCtx(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	return convert.OverviewToPB(m), nil
}

func (s *dashboardService) GetLoginTrend(ctx context.Context, req *dashboardv1.GetLoginTrendRequest) (*dashboardv1.GetLoginTrendResponse, error) {
	days := int(req.GetDays())
	if days <= 0 {
		days = 7 // 与迁移前 Atoi 容错一致：缺值/非正 → 7 天
	}
	points, err := s.biz.GetLoginTrend(ctx, dashboardTenantFromCtx(ctx), days)
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*dashboardv1.TrendPoint, 0, len(points))
	for _, p := range points {
		out = append(out, convert.TrendPointToPB(p))
	}
	return &dashboardv1.GetLoginTrendResponse{Points: out}, nil
}

func (s *dashboardService) GetOperationActions(ctx context.Context, _ *dashboardv1.GetOperationActionsRequest) (*dashboardv1.GetOperationActionsResponse, error) {
	items, err := s.biz.GetOperationActionDistribution(ctx, dashboardTenantFromCtx(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*dashboardv1.DistributionItem, 0, len(items))
	for _, it := range items {
		out = append(out, convert.DistributionItemToPB(it))
	}
	return &dashboardv1.GetOperationActionsResponse{Items: out}, nil
}

func (s *dashboardService) GetLoginStatus(ctx context.Context, _ *dashboardv1.GetLoginStatusRequest) (*dashboardv1.GetLoginStatusResponse, error) {
	items, err := s.biz.GetLoginStatusDistribution(ctx, dashboardTenantFromCtx(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*dashboardv1.DistributionItem, 0, len(items))
	for _, it := range items {
		out = append(out, convert.DistributionItemToPB(it))
	}
	return &dashboardv1.GetLoginStatusResponse{Items: out}, nil
}
