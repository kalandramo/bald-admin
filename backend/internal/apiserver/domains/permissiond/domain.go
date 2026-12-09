// Package permissiond 是 permission 域的装配声明包。
// 包定位、依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
package permissiond

import (
	"context"
	"net/http"

	"google.golang.org/grpc"

	permissionv1 "github.com/kalandramo/bald-admin/api/gen/go/permission/v1"
	permissionbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/permission"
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
	// Store 权限仓储（InitBridges 的 repos.Permission 同一实例，无双构造）。
	Store func() *store.Store[authmodel.Permission]
	// PolicyStore 角色策略仓储（repos.RolePolicy——permission biz 的策略评估面）。
	PolicyStore func() *store.Store[authmodel.RolePolicy]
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

// Domain 是 permission 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain；Services 委托 secretgrpc.NewPermissionServer——传输
// 适配不搬家）。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps // 指针：闭包在 Setup 之后读到注入值（getter 迟到取用）
	var biz *permissionbiz.Biz
	dom := domains.StandardDomain("permission", "permissiond",
		func(context.Context, api.Runtime) error {
			st, err := domains.RequireStore("permissiond", "permission store", d.Store())
			if err != nil {
				return err
			}
			biz = permissionbiz.New(st, d.PolicyStore())
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("permissiond", h)
			if err != nil {
				return err
			}
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			hgin.BindPermission(g, hgin.NewPermissionService(biz), hgin.PBJSONOpts()...)
			return nil
		},
	)
	dom.Services = func(s *grpc.Server) {
		permissionv1.RegisterPermissionServiceServer(s, secretgrpc.NewPermissionServer(biz))
	}
	// 路由清单引用生成物（与 Bind* 同源于注解）：--plan/doctor 可见。
	dom.RouteTable = routes.Permission
	return dom
}
