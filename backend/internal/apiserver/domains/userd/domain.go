// Package userd 是 user 域的装配声明包。包定位、
// 依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// 与 tenant 的差异仅一处：user 是租户内读写域——隔离不经本域代码，
// 由 store 层（Where.T 自动过滤/写入注入）承担；本包 Wire 只构造 biz，无租户感知。
package userd

import (
	"context"
	"net/http"

	"google.golang.org/grpc"

	userv1 "github.com/kalandramo/bald-admin/api/gen/go/user/v1"
	userbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/user"
	"github.com/kalandramo/bald-admin/internal/apiserver/domains"
	hgin "github.com/kalandramo/bald-admin/internal/apiserver/handler/gin"
	secretgrpc "github.com/kalandramo/bald-admin/internal/apiserver/handler/grpc"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	routes "github.com/kalandramo/bald-admin/internal/apiserver/routes"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/store"
)

// Deps 域的外部依赖（装配层 getter 注入；语义同 tenantd.Deps）。
type Deps struct {
	// Store 用户仓储（InitBridges 的 repos.User 同一实例——auth 的登录链路
	// 与 org/dashboard/message/portal 等共享同一仓储，无双构造）。
	Store func() *store.Store[authmodel.User]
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

// Domain 是 user 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain；Services 委托 secretgrpc.NewUserServer——传输适配
// 不搬家）。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps // 指针：闭包在 Setup 之后读到注入值（getter 迟到取用）
	var biz *userbiz.Biz
	dom := domains.StandardDomain("user", "userd",
		func(context.Context, api.Runtime) error {
			st, err := domains.RequireStore("userd", "user store", d.Store())
			if err != nil {
				return err
			}
			biz = userbiz.New(st)
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("userd", h)
			if err != nil {
				return err
			}
			// REST 面挂载：组级三件套中间件 + 注解派生绑定（owned 生成物）。
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindUser(g, hgin.NewUserService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.Services = func(s *grpc.Server) {
		userv1.RegisterUserServiceServer(s, secretgrpc.NewUserServer(biz))
	}
	// 路由清单引用生成物（与 Bind* 同源于注解）：--plan/doctor 可见。
	dom.RouteTable = routes.User
	return dom
}
