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

	securityaudit "github.com/kalandramo/bald-admin/internal/security/audit"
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
// prefix 留空（""）——注解携带全路径（/v1/...），组只承担中间件不加路径段。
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

// AuthedGroupWithObject 同 AuthedGroup，但 authz 的 object 固定为给定值——
// 管理面特例：/admin/v1 的路径首段归一化结果是 "admin"，与 /admin/components
// 组件目录撞名（给 viewer 开 "admin" 只读会连带放开组件目录，实测回归
// TestAdmin_Forbidden 由 403 变 200），故固定为 "admin_portal"。
func AuthedGroupWithObject(e *gingonic.Engine, prefix string, a authn.Authenticator, az authz.Authorizer, object string) *gingonic.RouterGroup {
	g := e.Group(prefix)
	g.Use(authnMiddleware(a))
	g.Use(auditMiddleware())
	g.Use(mw.GinHandler(mw.Authz(az,
		mw.WithObjectResolver(func(string) string { return object }),
		mw.WithActionResolver(authz.DefaultHTTPActionFromOperation),
	)))
	return g
}

// AuthnGroup 构造只挂认证的挂载组（无 audit、无 authz）——auth/logout 专用：
// 迁移前 logout 在 `e.Group("/v1")` 内只 Use(authnMiddleware)，显式跳过 authzMW
// （「对自己 token 的操作」不属任何业务资源权限点），也没有 auditMiddleware
// （auth 域登录链路自己写审计）。迁移到注解派生后必须保持这一层，否则会给
// logout 无声新增 audit/authz 行为。
func AuthnGroup(e *gingonic.Engine, a authn.Authenticator) *gingonic.RouterGroup {
	g := e.Group("")
	g.Use(authnMiddleware(a))
	return g
}

// ClientInfoGroup 构造客户端信息注入组（无认证、无授权、无审计）——公开
// 认证端点用。D4：login 迁移前由 handler 用 c.ClientIP()/UserAgent() 强制
// 覆盖 Credential 字段；改注解派生后 service 拿不到 gin.Context，故在此把
// IP/UA 写入请求 ctx，service 经 securityaudit.ClientInfoFromContext 读取。
// 其余公开路由共享本组也只多一次 ctx 注入，不改变行为。
func ClientInfoGroup(e *gingonic.Engine) *gingonic.RouterGroup {
	g := e.Group("")
	g.Use(func(c *gingonic.Context) {
		ctx := securityaudit.WithClientInfo(c.Request.Context(), c.ClientIP(), c.Request.UserAgent())
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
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
