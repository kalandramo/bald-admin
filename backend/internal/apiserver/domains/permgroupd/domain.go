// Package permgroupd 是 permgroup 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// REST 面由 gen domain 从 permgroup.proto 注解派生（BindPermissionGroup +
// BindPolicyEvaluationLog）；本包只负责装配声明与组级中间件挂载。
package permgroupd

import (
	"context"
	"net/http"

	pgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/permgroup"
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
	// GroupStore PermissionGroup 仓储（InitBridges 的 repos.PermGroup 同一实例，无双构造）。
	GroupStore func() *store.Store[authmodel.PermissionGroup]
	// EvalLogStore PolicyEvaluationLog 仓储（InitBridges 的 repos.PolicyEvalLog 同一实例，无双构造）。
	EvalLogStore func() *store.Store[authmodel.PolicyEvaluationLog]
	// Authn 认证器（带吊销检查；Routes 时点已就绪）。
	Authn func() authn.Authenticator
	// Authz 授权器（casbin 桥接；Routes 时点已就绪）。
	Authz func() authz.Authorizer
}

// wired 是域 Wire 构造的 biz 端口。授权记录装饰器（bootstrap.Authorizer 最外层的
// RecordingAuthorizer）经装配层注入的迟到 getter 读取同一实例——与 taskd/messaged
// 同款（见 taskd/domain.go 的 Biz() 注），无双构造。
var wired *pgbiz.Biz

// Biz 返回 permgroup 域的 biz 端口（未 Wire 时 nil——调用方判空即降级不记录）。
func Biz() *pgbiz.Biz { return wired }

// deps 是装配层经 Setup 注入的依赖。Domain 是包级声明值（AppSpec 生成物
// internal/domainset/domains.gen.go 直接引用它）；内部闭包在 Wire 时才取用
// deps，故 Setup 必须先于装配选项收集调用。
var deps Deps

// Setup 登记装配层依赖。
func Setup(d Deps) { deps = d }

// Domain 是 permgroup 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain）：routes 委托组级三件套 + 两个 Bind*（注解派生）；
// 无 gRPC 面，Services 不声明。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps
	var biz *pgbiz.Biz
	dom := domains.StandardDomain("permgroup", "permgroupd",
		func(context.Context, api.Runtime) error {
			gs, err := domains.RequireStore("permgroupd", "store", d.GroupStore())
			if err != nil {
				return err
			}
			els, err := domains.RequireStore("permgroupd", "store", d.EvalLogStore())
			if err != nil {
				return err
			}
			biz = pgbiz.New(gs, els)
			wired = biz
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("permgroupd", h)
			if err != nil {
				return err
			}
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindPermissionGroup(g, hgin.NewPermissionGroupService(biz), hgin.PBJSONOpts()...)
			hgin.BindPolicyEvaluationLog(g, hgin.NewPolicyEvaluationLogService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.RouteTable = routes.Permgroup
	return dom
}
