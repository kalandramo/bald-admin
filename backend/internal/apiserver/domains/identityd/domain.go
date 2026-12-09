// Package identityd 是 identity 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// REST 面由 gen domain 从 identity.proto 注解派生（四个 service）；公开
// credentials/verify 挂裸 e，其余挂 AuthedGroup。仓储全为 InitBridges 产物。
package identityd

import (
	"context"
	"net/http"

	identitybiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/identity"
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
	// CredentialStore UserCredential 仓储（InitBridges 的 repos.Credential 同一实例，无双构造）。
	CredentialStore func() *store.Store[authmodel.UserCredential]
	// LoginPolicyStore LoginPolicy 仓储（InitBridges 的 repos.LoginPolicy 同一实例，无双构造）。
	LoginPolicyStore func() *store.Store[authmodel.LoginPolicy]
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

// Domain 是 identity 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain）：公开 verify 挂裸 e，其余四个 service 走注解派生
// Bind* + 组级中间件；无 gRPC 面，Services 不声明。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps
	var biz *identitybiz.Biz
	dom := domains.StandardDomain("identity", "identityd",
		func(context.Context, api.Runtime) error {
			cs, err := domains.RequireStore("identityd", "store", d.CredentialStore())
			if err != nil {
				return err
			}
			lps, err := domains.RequireStore("identityd", "store", d.LoginPolicyStore())
			if err != nil {
				return err
			}
			biz = identitybiz.New(cs, lps)
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("identityd", h)
			if err != nil {
				return err
			}
			// 公开 verify 挂裸 e（迁移前 e.POST 无 authn/authz/audit）。
			hgin.BindIdentityPublic(e, hgin.NewIdentityPublicService(biz), hgin.PBJSONOpts()...)
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindCredential(g, hgin.NewCredentialService(biz), hgin.PBJSONOpts()...)
			hgin.BindLoginPolicy(g, hgin.NewLoginPolicyService(biz), hgin.PBJSONOpts()...)
			hgin.BindProfile(g, hgin.NewProfileService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.RouteTable = routes.Identity
	return dom
}
