// Package secretd 是 secret 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// 与 tenant 的差异一处：biz 构造带 Cache-Aside 后端（cache.Cache）——「配置驱动
// RedisCache 优先、env 兼容通道兜底」的抉择在装配层 BeforeStart 完成，域经
// Deps.Cache getter 迟到取用（抉择逻辑住装配层，域只消费产物）。
package secretd

import (
	"context"
	"net/http"

	"google.golang.org/grpc"

	adminv1 "github.com/kalandramo/bald-admin/api/gen/go/secret/v1"
	secretbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/secret"
	"github.com/kalandramo/bald-admin/internal/apiserver/domains"
	hgin "github.com/kalandramo/bald-admin/internal/apiserver/handler/gin"
	secretgrpc "github.com/kalandramo/bald-admin/internal/apiserver/handler/grpc"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	routes "github.com/kalandramo/bald-admin/internal/apiserver/routes"
	"github.com/kalandramo/bald/cache"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/store"
)

// Deps 域的外部依赖（装配层 getter 注入；语义同 tenantd.Deps）。
type Deps struct {
	// Store secret 仓储（InitBridges 的 repos.Secret 同一实例，无双构造）。
	Store func() *store.Store[authmodel.Secret]
	// Cache Cache-Aside 后端（装配层已抉择：RedisCache 优先、env 兜底；
	// nil=禁用缓存，biz 内判 nil 直连 store）。
	Cache func() cache.Cache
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

// Domain 是 secret 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain；Services 委托 secretgrpc.NewServer——传输适配不搬家）。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps // 指针：闭包在 Setup 之后读到注入值（getter 迟到取用）
	var biz *secretbiz.SecretBiz
	dom := domains.StandardDomain("secret", "secretd",
		func(context.Context, api.Runtime) error {
			st, err := domains.RequireStore("secretd", "secret store", d.Store())
			if err != nil {
				return err
			}
			biz = secretbiz.New(st, d.Cache())
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("secretd", h)
			if err != nil {
				return err
			}
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindSecret(g, hgin.NewSecretService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.Services = func(s *grpc.Server) {
		adminv1.RegisterSecretServiceServer(s, secretgrpc.NewServer(biz))
	}
	// 路由清单引用生成物（与 Bind* 同源于注解）：--plan/doctor 可见。
	dom.RouteTable = routes.Secret
	return dom
}
