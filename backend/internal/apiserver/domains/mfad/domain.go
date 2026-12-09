// Package mfad 是 mfa 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// REST 面由 gen domain 从 mfa.proto 注解派生（两个 service）；公开
// challenge/verify 挂裸 e，其余挂 AuthedGroup。挑战存储（Redis）由装配层
// BeforeStart 随 TokenStore 同点抉择（无 Redis 保持 nil——MFA 安全边界
// fail-closed），域经 Deps getter 迟到取用。
package mfad

import (
	"context"
	"net/http"

	mfabiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/mfa"
	"github.com/kalandramo/bald-admin/internal/apiserver/domains"
	hgin "github.com/kalandramo/bald-admin/internal/apiserver/handler/gin"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	routes "github.com/kalandramo/bald-admin/internal/apiserver/routes"
	"github.com/kalandramo/bald-admin/internal/security/mfa"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/store"
)

// Deps 域的外部依赖（装配层 getter 注入；语义同 tenantd.Deps——域 Wire 晚于
// 业务 BeforeStart 执行，届时仓储/认证器均已就绪）。
type Deps struct {
	// FactorStore UserMFAFactor 仓储（InitBridges 的 repos.MFAFactor 同一实例，无双构造）。
	FactorStore func() *store.Store[authmodel.UserMFAFactor]
	// Challenges MFA 挑战存储（装配层 BeforeStart 抉择的 Redis 存储；nil=无
	// Redis 禁用态，biz 判 nil 返回错误 fail-closed——MFA 是安全边界）。
	Challenges func() mfa.ChallengeStore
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

// Domain 是 mfa 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain）：公开 challenge/verify 挂裸 e，其余 service 走注解
// 派生 Bind* + 组级中间件；无 gRPC 面，Services 不声明。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps
	var biz *mfabiz.Biz
	dom := domains.StandardDomain("mfa", "mfad",
		func(context.Context, api.Runtime) error {
			st, err := domains.RequireStore("mfad", "store", d.FactorStore())
			if err != nil {
				return err
			}
			biz = mfabiz.New(st, d.Challenges())
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("mfad", h)
			if err != nil {
				return err
			}
			// 公开 challenge/verify 挂裸 e（迁移前 e.POST 无中间件）。
			hgin.BindMFAPublic(e, hgin.NewMFAPublicService(biz), hgin.PBJSONOpts()...)
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindMFA(g, hgin.NewMFAService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.RouteTable = routes.Mfa
	return dom
}
