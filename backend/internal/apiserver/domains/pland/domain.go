// Package pland 是 plan 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// REST 面由 gen domain 从 plan.proto 注解派生（BindPlan / BindPlanModule /
// BindPlanQuota 三个 service）；本包只负责装配声明与组级中间件挂载。
package pland

import (
	"context"
	"net/http"

	planbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/plan"
	"github.com/kalandramo/bald-admin/internal/apiserver/domains"
	hgin "github.com/kalandramo/bald-admin/internal/apiserver/handler/gin"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	routes "github.com/kalandramo/bald-admin/internal/apiserver/routes"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/store"
)

// Deps 域的外部依赖（装配层 getter 注入；语义同 tenantd.Deps——域 Wire 晚于
// 业务 BeforeStart 执行，届时仓储/认证器均已就绪）。
type Deps struct {
	// PlanStore Plan 仓储（InitBridges 的 repos.Plan 同一实例，无双构造）。
	PlanStore func() *store.Store[authmodel.Plan]
	// ModuleStore PlanModule 仓储（InitBridges 的 repos.PlanModule 同一实例，无双构造）。
	ModuleStore func() *store.Store[authmodel.PlanModule]
	// QuotaStore PlanQuota 仓储（InitBridges 的 repos.PlanQuota 同一实例，无双构造）。
	QuotaStore func() *store.Store[authmodel.PlanQuota]
	// Authn 认证器（带吊销检查；Routes 时点已就绪）。
	Authn func() authn.Authenticator
	// Authz 授权器（casbin 桥接；Routes 时点已就绪）。
	Authz func() authz.Authorizer
}

// deps 是装配层经 Setup 注入的依赖。Domain 是包级声明值（AppSpec 生成物
// internal/domainset/domains.gen.go 直接引用它）；内部闭包在 Wire 时才取用
// deps，故 Setup 必须先于装配选项收集调用。
var deps Deps

// Setup 登记装配层依赖。
func Setup(d Deps) { deps = d }

// Domain 是 plan 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain）：routes 委托组级三件套 + 三个 hgin.Bind*（注解
// 派生）；无 gRPC 面，Services 不声明。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps
	var biz *planbiz.Biz
	dom := domains.StandardDomain("plan", "pland",
		func(context.Context, api.Runtime) error {
			ps, err := domains.RequireStore("pland", "store", d.PlanStore())
			if err != nil {
				return err
			}
			ms, err := domains.RequireStore("pland", "store", d.ModuleStore())
			if err != nil {
				return err
			}
			qs, err := domains.RequireStore("pland", "store", d.QuotaStore())
			if err != nil {
				return err
			}
			biz = planbiz.New(ps, ms, qs)
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("pland", h)
			if err != nil {
				return err
			}
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindPlan(g, hgin.NewPlanService(biz), hgin.PBJSONOpts()...)
			hgin.BindPlanModule(g, hgin.NewPlanModuleService(biz), hgin.PBJSONOpts()...)
			hgin.BindPlanQuota(g, hgin.NewPlanQuotaService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.RouteTable = routes.Plan
	return dom
}
