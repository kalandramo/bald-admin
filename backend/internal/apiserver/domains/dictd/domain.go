// Package dictd 是 dict 域的装配声明包。包定位、
// 依赖取用约定与跨域规则见同目录 tenantd 的 domain.go 头注。
//
// 差异两处：① biz 构造带 Cache-Aside 后端（同 secretd，抉择住装配层，经
// Deps.Cache getter 迟到取用）；② gRPC 面是**双 service**（DictType + DictEntry
// 共用同一 dict biz）——Services 一次回调登记两条。
// language 域依附判定：biz/v1/language 与 dict 零 import 关系，
// 独立声明包（domains/languaged），不并入本域。
package dictd

import (
	"context"
	"net/http"

	"google.golang.org/grpc"

	dictv1 "github.com/kalandramo/bald-admin/api/gen/go/dict/v1"
	dictbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/dict"
	"github.com/kalandramo/bald-admin/internal/apiserver/domains"
	hgin "github.com/kalandramo/bald-admin/internal/apiserver/handler/gin"
	secretgrpc "github.com/kalandramo/bald-admin/internal/apiserver/handler/grpc"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	"github.com/kalandramo/bald-admin/internal/apiserver/routes"
	"github.com/kalandramo/bald/cache"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/store"
)

// Deps 域的外部依赖（装配层 getter 注入；语义同 tenantd.Deps）。
type Deps struct {
	// TypeStore 字典类型仓储（InitBridges 的 repos.DictType 同一实例）。
	TypeStore func() *store.Store[authmodel.DictType]
	// EntryStore 字典项仓储（repos.DictEntry——与类型仓储同批建立）。
	EntryStore func() *store.Store[authmodel.DictEntry]
	// Cache Cache-Aside 后端（装配层已抉择：RedisCache 优先、env 兜底；
	// nil=禁用缓存，biz 内判 nil 直连 store）。
	Cache func() cache.Cache
	// Authn 认证器（带吊销检查；路由节点执行时已就绪）。
	Authn func() authn.Authenticator
	// Authz 授权器（casbin 桥接；路由节点执行时已就绪）。
	Authz func() authz.Authorizer
}

// deps 是装配层经 Setup 注入的依赖。Domain 是包级声明值（AppSpec 生成物
// internal/domainset/domains.gen.go 直接引用它）；内部闭包在 Wire 时才取用
// deps，故 Setup 必须先于装配选项收集调用。
var deps Deps

// Setup 登记装配层依赖。
func Setup(d Deps) { deps = d }

// Domain 是 dict 域的装配声明值（biz+routes 声明节点，通用拓扑见
// domains.StandardDomain）；Services 是 server 构建时的延迟注册回调——
// grpc.Server 在域窗口里还不存在，故服务注册不经 ApplyNode。
var Domain = buildDomain()

func buildDomain() api.Domain {
	d := &deps // 指针：闭包在 Setup 之后读到注入值（getter 迟到取用）
	var biz *dictbiz.Biz
	dom := domains.StandardDomain("dict", "dictd",
		func(context.Context, api.Runtime) error {
			ts, err := domains.RequireStore("dictd", "dict type store", d.TypeStore())
			if err != nil {
				return err
			}
			es, err := domains.RequireStore("dictd", "dict entry store", d.EntryStore())
			if err != nil {
				return err
			}
			biz = dictbiz.New(ts, es, d.Cache())
			return nil
		},
		func(h http.Handler) error {
			e, err := domains.AssertGin("dictd", h)
			if err != nil {
				return err
			}
			// REST 面挂载：组级三件套中间件 + 注解派生绑定（Bind* 由 gen domain
			// 从 dict.proto 生成，owned；本包不再手写路由注册）。protojson 全仓
			// 约定经 PBJSONOpts 在注册点透传。
			g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
			svc := hgin.NewDictService(biz)
			hgin.BindDictType(g, svc, hgin.PBJSONOpts()...)
			hgin.BindDictEntry(g, svc, hgin.PBJSONOpts()...)
			return nil
		},
	)
	// 路由清单引用生成物（与 Bind* 同源于注解）：--plan/doctor 才能列出本域
	// 路由，跨域路径冲突在计划期报错。
	dom.RouteTable = routes.Dict
	dom.Services = func(s *grpc.Server) {
		dictv1.RegisterDictTypeServiceServer(s, secretgrpc.NewDictTypeServer(biz))
		dictv1.RegisterDictEntryServiceServer(s, secretgrpc.NewDictEntryServer(biz))
	}
	return dom
}
