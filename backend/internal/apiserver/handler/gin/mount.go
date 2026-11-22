// mount.go 域 REST 面的挂载助手：认证/审计/授权三件套分组 + protojson
// 全仓选项的注册点注入。
//
// 迁移背景（REST 面收敛到注解驱动）：gen domain 的 Bind*（owned 生成物）
// 负责路由注册与编解码，本文件负责挂载期的应用侧语义——
//   - 组级中间件（authn → audit → authz 的次序契约见 auditMiddleware 注）；
//   - protojson 编解码约定（pbJSONOpts：DiscardUnknown + UseProtoNames，
//     UseProtoNames 是前端 types/api.ts 按 snake_case 建模的硬需求）经
//     PBJSONOpts() 在 Bind* 调用点透传，生成物不绑定应用侧选项。
//
// 特例：管理面（/admin/v1）的 authz 用**固定 object** 解析器（admin_portal），
// 避免与 /admin/components 撞名（见 admin_portal.go）——该组由 portald 自建，
// 不走 AuthedGroup 默认解析器。

package gin

import (
	gingonic "github.com/gin-gonic/gin"

	web "github.com/kalandramo/bald/transport/web"

	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	mw "github.com/kalandramo/bald/pkg/middleware"
)

// PBJSONOpts 返回本应用 protojson 的统一选项（绑定宽松 DiscardUnknown +
// 响应 snake_case UseProtoNames + Content-Type 无 charset）。REST 生成绑定
// 的注册点透传：hgin.BindX(g, svc, hgin.PBJSONOpts()...)。
func PBJSONOpts() []web.ProtoJSONOption {
	out := make([]web.ProtoJSONOption, len(pbJSONOpts))
	copy(out, pbJSONOpts)
	return out
}

// AuthedGroup 构造域 REST 面挂载组：authn → audit → authz 三层中间件
// （次序契约见 auditMiddleware 注），对象/动作解析器取默认路径归一化
// （DefaultHTTPObjectFromOperation / DefaultHTTPActionFromOperation）。
// prefix 留空（"")——注解携带全路径（/v1/...），组只承担中间件不加路径段。
//
// 等价性：与迁移前各 Register* 的「Group + Use(authn) + Use(audit) +
// 路由级 authzMW」逐项一致——authz 从路由级移到组级只改变挂载位置，
// 中间件闭包逐请求执行，语义不变。
func AuthedGroup(e *gingonic.Engine, prefix string, a authn.Authenticator, az authz.Authorizer) *gingonic.RouterGroup {
	g := e.Group(prefix)
	g.Use(authnMiddleware(a))
	g.Use(auditMiddleware())
	g.Use(authzMiddleware(az))
	return g
}

// authzMiddleware 默认解析器的授权中间件（与迁移前各文件内联的 authzMW
// 同一构造）。
func authzMiddleware(az authz.Authorizer) gingonic.HandlerFunc {
	return mw.GinHandler(mw.Authz(az,
		mw.WithObjectResolver(authz.DefaultHTTPObjectFromOperation),
		mw.WithActionResolver(authz.DefaultHTTPActionFromOperation),
	))
}
