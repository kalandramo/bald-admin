// Package seeddata 写入 MVP 初始业务数据（租户/用户/角色/字典等种子）。
//
// S4 从 bootstrap 拆出：种子是**业务数据**而非装配胶水，独立成包后
// bootstrap 只保留桥接与构造职责。行为与原 bootstrap.seed/seedPolicies 一致。
package seeddata

import (
	"context"

	"github.com/kalandramo/bald/pkg/store"
	"golang.org/x/crypto/bcrypt"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	"github.com/kalandramo/bald-admin/internal/bootstrap/repo"
)

// Bootstrap 写入 MVP 初始用户与角色（生产应走迁移脚本/初始化任务）。
func Bootstrap(ctx context.Context, repos *repo.Repositories) error {
	// 租户种子：platform（平台租户）、t-default/t-other，
	// 与存量 users/secrets 的租户维度对齐。
	tenants := []*authmodel.Tenant{
		{ID: "platform", Name: "平台租户", Status: "ON", Remark: "平台管理上下文"},
		{ID: "t-default", Name: "默认租户", Status: "ON"},
		{ID: "t-other", Name: "第二租户", Status: "ON", Remark: "多租户隔离验证用"},
	}
	for _, t := range tenants {
		if err := repos.Tenant.Create(ctx, t); err != nil && err != store.ErrConflict {
			return err
		}
	}
	roles := []*authmodel.Role{
		{ID: "admin", Perms: "secret:get,secret:delete,auth:get,SecretService.GetSecret:call,SecretService.DeleteSecret:call,UserService.ListUsers:call,AuthService.WhoAmI:call"},
		{ID: "viewer", Perms: "secret:get,auth:get,SecretService.GetSecret:call,UserService.ListUsers:call"},
		// superadmin 是**平台级身份标记**，刻意不给 Perms——它只回答「是否按
		// 租户切分数据」（见 authmodel.RoleSuperAdmin 的语义边界），
		// 不参与 casbin 授权。给它权限需另外加 RolePolicy 行（当前刻意不加，
		// 保持「平台身份」与「权限等级」两个维度正交）。
		{ID: authmodel.RoleSuperAdmin, Perms: ""},
	}
	for _, r := range roles {
		if err := repos.Role.Create(ctx, r); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 密码以 bcrypt 哈希写入（不再明文存储）。
	adminHash, err := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	aliceHash, err := bcrypt.GenerateFromPassword([]byte("alice123"), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	users := []*authmodel.User{
		// u-admin 带 superadmin 角色 → 签发 Platform=true 的令牌（跨租户视图）。
		// **admin 保持在首位**：RolesList()[0] 被 store_login_e2e_test 断言为
		// "admin"（见该测试 :64），追加角色不得改变首位。
		{ID: "u-admin", Username: "admin", PasswordHash: string(adminHash), TenantID: "t-default", Roles: "admin," + authmodel.RoleSuperAdmin},
		{ID: "u-alice", Username: "alice", PasswordHash: string(aliceHash), TenantID: "t-default", Roles: "viewer"},
		// 第二租户用户：无 secret 权限，用于验证多租户隔离（越权跨租户检索被拦）。
		{ID: "u-bob", Username: "bob", PasswordHash: string(aliceHash), TenantID: "t-other", Roles: "viewer"},
	}
	for _, u := range users {
		if err := repos.User.Create(ctx, u); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 受限资源：跨租户落 1 条 t-default + 1 条 t-other，验证真实 DAL 与多租户隔离。
	secrets := []*authmodel.Secret{
		{ID: "s-db-pwd", Name: "数据库口令", Content: "rds-t-default-9f3a2c", TenantID: "t-default"},
		{ID: "s-api-key", Name: "开放平台密钥", Content: "ak-t-default-77be10", TenantID: "t-default"},
		{ID: "s-other-pwd", Name: "他租户口令", Content: "rds-t-other-1d4e8f", TenantID: "t-other"},
	}
	for _, s := range secrets {
		if err := repos.Secret.Create(ctx, s); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 菜单种子（2 目录 + 6 页面 + 1 按钮）：树形 ParentID 显式编死，
	// Order 控制展示顺序。
	menus := []*authmodel.Menu{
		{ID: "menu-dashboard", Type: "CATALOG", Name: "Dashboard", Path: "/dashboard", Title: "仪表盘", Icon: "lucide:layout-dashboard", Order: -1},
		{ID: "menu-dashboard-overview", ParentID: "menu-dashboard", Type: "MENU", Name: "Overview", Path: "/dashboard/overview", Title: "总览", Order: 1},
		{ID: "menu-system", Type: "CATALOG", Name: "System", Path: "/system", Title: "系统管理", Icon: "lucide:settings", Order: 2000},
		{ID: "menu-tenant", ParentID: "menu-system", Type: "MENU", Name: "Tenant", Path: "/tenant", Title: "租户管理", Order: 1},
		{ID: "menu-user", ParentID: "menu-system", Type: "MENU", Name: "User", Path: "/user", Title: "用户管理", Order: 2},
		{ID: "menu-menu", ParentID: "menu-system", Type: "MENU", Name: "Menu", Path: "/menu", Title: "菜单管理", Order: 3},
		{ID: "menu-permission", ParentID: "menu-system", Type: "MENU", Name: "Permission", Path: "/permission", Title: "权限管理", Order: 4},
		{ID: "menu-secret", ParentID: "menu-system", Type: "MENU", Name: "Secret", Path: "/secret", Title: "机密管理", Order: 5},
		{ID: "menu-dict", ParentID: "menu-system", Type: "MENU", Name: "Dict", Path: "/dict", Title: "字典管理", Order: 6},
		{ID: "menu-file", ParentID: "menu-system", Type: "MENU", Name: "File", Path: "/file", Title: "文件管理", Order: 7},
		{ID: "menu-audit", ParentID: "menu-system", Type: "MENU", Name: "Audit", Path: "/audit", Title: "审计日志", Order: 8},
		{ID: "menu-secret-delete", ParentID: "menu-secret", Type: "BUTTON", Name: "DeleteSecret", Path: "secret:delete", Title: "删除机密", Order: 1},
	}
	for _, m := range menus {
		if err := repos.Menu.Create(ctx, m); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 权限点种子（注册表 + 菜单可见性关联；未注册的权限码仍可被 Role.Perms
	// 引用——本表是元数据，非授权判定依据）。
	perms := []*authmodel.Permission{
		{ID: "auth:get", Name: "访问认证接口"},
		{ID: "secret:list", Name: "列出机密", MenuIDs: "menu-secret"},
		{ID: "secret:delete", Name: "删除机密", MenuIDs: "menu-secret-delete"},
		{ID: "tenant:list", Name: "列出租户", MenuIDs: "menu-tenant"},
		{ID: "user:list", Name: "列出用户", MenuIDs: "menu-user"},
		{ID: "menu:list", Name: "列出菜单", MenuIDs: "menu-menu"},
		{ID: "permission:list", Name: "列出权限", MenuIDs: "menu-permission"},
		{ID: "dict_type:list", Name: "列出字典类型", MenuIDs: "menu-dict"},
		{ID: "dict_entry:list", Name: "列出字典项", MenuIDs: "menu-dict"},
		{ID: "file:list", Name: "列出文件", MenuIDs: "menu-file"},
		{ID: "audit:list", Name: "查询审计日志", MenuIDs: "menu-audit"},
	}
	for _, p := range perms {
		if err := repos.Permission.Create(ctx, p); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 字典种子（3 组类型 + 8 条条目）。字典是租户级业务数据，种子归属 t-default
	// ——租户字段由实体显式携带（启动 ctx 无租户 claims，injectWriteTenant 跳过
	// 注入，与 Secret 种子同构）。
	dictTypes := []*authmodel.DictType{
		{ID: "gender", TenantID: "t-default", TypeName: "性别", SortOrder: 1},
		{ID: "status", TenantID: "t-default", TypeName: "状态", SortOrder: 2},
		{ID: "yes_no", TenantID: "t-default", TypeName: "是否", SortOrder: 3},
	}
	for _, t := range dictTypes {
		if err := repos.DictType.Create(ctx, t); err != nil && err != store.ErrConflict {
			return err
		}
	}
	num1, num2, num3 := int32(1), int32(2), int32(3)
	dictEntries := []*authmodel.DictEntry{
		{ID: "gender:male", TenantID: "t-default", TypeCode: "gender", Value: "male", Label: "男", SortOrder: 1},
		{ID: "gender:female", TenantID: "t-default", TypeCode: "gender", Value: "female", Label: "女", SortOrder: 2},
		{ID: "gender:unknown", TenantID: "t-default", TypeCode: "gender", Value: "unknown", Label: "未知", Numeric: &num3, SortOrder: 3},
		{ID: "status:on", TenantID: "t-default", TypeCode: "status", Value: "on", Label: "启用", Numeric: &num1, SortOrder: 1},
		{ID: "status:off", TenantID: "t-default", TypeCode: "status", Value: "off", Label: "禁用", Numeric: &num2, SortOrder: 2},
		{ID: "status:frozen", TenantID: "t-default", TypeCode: "status", Value: "frozen", Label: "冻结", Numeric: &num3, SortOrder: 3},
		{ID: "yes_no:y", TenantID: "t-default", TypeCode: "yes_no", Value: "y", Label: "是", Numeric: &num1, SortOrder: 1},
		{ID: "yes_no:n", TenantID: "t-default", TypeCode: "yes_no", Value: "n", Label: "否", Numeric: &num2, SortOrder: 2},
	}
	for _, e := range dictEntries {
		if err := repos.DictEntry.Create(ctx, e); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 语言种子：7 条（zh-CN 为默认；sort_order 0/1/100——zh-CN 最小在前）。
	languages := []*authmodel.Language{
		{ID: "zh-CN", LanguageName: "中文（简体）", NativeName: "简体中文", IsDefault: true, IsEnabled: true, SortOrder: 0},
		{ID: "en-US", LanguageName: "英语", NativeName: "English", IsEnabled: true, SortOrder: 1},
		{ID: "zh-TW", LanguageName: "中文（繁体）", NativeName: "繁體中文", IsEnabled: true, SortOrder: 100},
		{ID: "ja-JP", LanguageName: "日语", NativeName: "日本語", IsEnabled: true, SortOrder: 100},
		{ID: "ko-KR", LanguageName: "韩语", NativeName: "한국어", IsEnabled: true, SortOrder: 100},
		{ID: "es-ES", LanguageName: "西班牙语", NativeName: "Español", IsEnabled: true, SortOrder: 100},
		{ID: "fr-FR", LanguageName: "法语", NativeName: "Français", IsEnabled: true, SortOrder: 100},
	}
	for _, l := range languages {
		if err := repos.Language.Create(ctx, l); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 角色策略种子（casbin p 行数据化）：各角色授权规则
	// + menu/permission 管理域（仅 admin 写，viewer 只读）。
	// RolePolicy 自增主键无业务唯一键，防重复种子用「非空即跳过」。
	return seedPolicies(ctx, repos)
}

// seedPolicies 种子化 casbin p 行（角色策略）。
// g 行（subject→角色）不落表，装载时从 User.Roles 生成。
// 主键 role:object:action 冲突即重复策略，防重与其他种子同构（ErrConflict 容忍）。
func seedPolicies(ctx context.Context, repos *repo.Repositories) error {
	policies := []authmodel.RolePolicy{
		// admin：机密/认证/管理面。
		{Role: "admin", Object: "secret", Action: "get"},
		{Role: "admin", Object: "secret", Action: "delete"},
		{Role: "admin", Object: "secret", Action: "list"},
		{Role: "admin", Object: "auth", Action: "get"},
		// token 管理（GetAccessTokens/BlockToken/UnblockToken/RevokeTokenById）
		// 是**写操作**（POST）——授权归一化把 POST 映射为 "post"（DefaultHTTPAction），
		// 故需 {auth, post}（仅 {auth, get} 会 403）。
		{Role: "admin", Object: "auth", Action: "post"},
		// MFA 域。
		// **admin 与 viewer 都需 {mfa, get/post}**——MFA 是用户对**自己账号**的
		// 安全设置，任何登录用户都应能绑定/解绑自己的因子（MFA 管理面
		// 从 auth.FromContext 取 operator，强制只能操作本人）。
		// 越权面（操作**他人**因子）由 biz 层的归属校验兜底，不靠权限点区分。
		{Role: "admin", Object: "mfa", Action: "get"},
		{Role: "admin", Object: "mfa", Action: "post"},
		{Role: "viewer", Object: "mfa", Action: "get"},
		{Role: "viewer", Object: "mfa", Action: "post"},
		// 凭证与登录策略——**安全敏感，仅 admin**。
		// viewer 不得读写凭证/策略（凭证明文操作、策略配错会锁全员）。
		{Role: "admin", Object: "credentials", Action: "get"},
		{Role: "admin", Object: "credentials", Action: "post"},
		{Role: "admin", Object: "credentials", Action: "delete"},
		{Role: "admin", Object: "credentials", Action: "put"},
		{Role: "admin", Object: "login-policies", Action: "get"},
		{Role: "admin", Object: "login-policies", Action: "post"},
		{Role: "admin", Object: "login-policies", Action: "delete"},
		{Role: "admin", Object: "login-policies", Action: "put"},
		{Role: "admin", Object: "profile", Action: "get"},
		{Role: "admin", Object: "profile", Action: "post"},
		// viewer 只能操作自己的凭证（改密码），不能读他人。
		{Role: "viewer", Object: "credentials", Action: "post"},
		// 组织架构（org_unit / position）。
		// admin 全权；viewer 只读（组织架构是全员可见的公共组织信息）。
		// 动作**六元组**（对齐 dict 域先例，见下方 dict_type/dict_entry）：REST 归一化
		// 为 HTTP 动词小写（DefaultHTTPAction → get/post/put/delete），gRPC 归一化为
		// get/list/write（DefaultGRPCAction：Create/Update/BatchCreate→write，List→list）。
		// REST 只需 get/post/put/delete；gRPC 面另需 list/write，否则
		// ListOrgUnits(→list) 与 CreateOrgUnit(→write) 会因无策略行而 403。
		{Role: "admin", Object: "org-units", Action: "get"},
		{Role: "admin", Object: "org-units", Action: "post"},
		{Role: "admin", Object: "org-units", Action: "put"},
		{Role: "admin", Object: "org-units", Action: "delete"},
		{Role: "admin", Object: "org-units", Action: "list"},
		{Role: "admin", Object: "org-units", Action: "write"},
		{Role: "admin", Object: "positions", Action: "get"},
		{Role: "admin", Object: "positions", Action: "post"},
		{Role: "admin", Object: "positions", Action: "put"},
		{Role: "admin", Object: "positions", Action: "delete"},
		{Role: "admin", Object: "positions", Action: "list"},
		{Role: "admin", Object: "positions", Action: "write"},
		{Role: "viewer", Object: "org-units", Action: "get"},
		{Role: "viewer", Object: "org-units", Action: "list"},
		{Role: "viewer", Object: "positions", Action: "get"},
		{Role: "viewer", Object: "positions", Action: "list"},
		// 任务调度——**仅 admin**（启停任务影响后台作业，属运维面）。
		{Role: "admin", Object: "tasks", Action: "get"},
		{Role: "admin", Object: "tasks", Action: "post"},
		{Role: "admin", Object: "tasks", Action: "put"},
		{Role: "admin", Object: "tasks", Action: "delete"},
		// 站内消息。
		// 管理面（消息/分类 CRUD、发送、撤销）→ 仅 admin；
		// **收件箱 → 任何登录用户**（操作自己的收件箱）。
		{Role: "admin", Object: "messages", Action: "get"},
		{Role: "admin", Object: "messages", Action: "post"},
		{Role: "admin", Object: "messages", Action: "put"},
		{Role: "admin", Object: "messages", Action: "delete"},
		{Role: "admin", Object: "message-categories", Action: "get"},
		{Role: "admin", Object: "message-categories", Action: "post"},
		{Role: "admin", Object: "message-categories", Action: "put"},
		{Role: "admin", Object: "message-categories", Action: "delete"},
		{Role: "viewer", Object: "inbox", Action: "get"},
		{Role: "viewer", Object: "inbox", Action: "post"},
		{Role: "viewer", Object: "inbox", Action: "delete"},
		{Role: "admin", Object: "inbox", Action: "get"},
		{Role: "admin", Object: "inbox", Action: "post"},
		{Role: "admin", Object: "inbox", Action: "delete"},
		{Role: "admin", Object: "recipients", Action: "get"},
		{Role: "admin", Object: "recipients", Action: "post"},
		// dashboard 只读聚合（仅 admin——分析页是管理面功能）。
		{Role: "admin", Object: "dashboard", Action: "get"},
		// 权限组 + 策略评估日志（仅 admin——权限配置是管理面功能）。
		{Role: "admin", Object: "permission-groups", Action: "get"},
		{Role: "admin", Object: "permission-groups", Action: "post"},
		{Role: "admin", Object: "permission-groups", Action: "put"},
		{Role: "admin", Object: "permission-groups", Action: "delete"},
		{Role: "admin", Object: "policy-evaluation-logs", Action: "get"},
		// 套餐三件套（仅 admin）。
		{Role: "admin", Object: "plans", Action: "get"},
		{Role: "admin", Object: "plans", Action: "post"},
		{Role: "admin", Object: "plans", Action: "put"},
		{Role: "admin", Object: "plans", Action: "delete"},
		{Role: "admin", Object: "plan-modules", Action: "get"},
		{Role: "admin", Object: "plan-modules", Action: "post"},
		{Role: "admin", Object: "plan-modules", Action: "put"},
		{Role: "admin", Object: "plan-modules", Action: "delete"},
		{Role: "admin", Object: "plan-quotas", Action: "get"},
		{Role: "admin", Object: "plan-quotas", Action: "post"},
		{Role: "admin", Object: "plan-quotas", Action: "put"},
		{Role: "admin", Object: "plan-quotas", Action: "delete"},
		{Role: "admin", Object: "admin", Action: "get"},
		{Role: "admin", Object: "admin", Action: "post"},
		{Role: "admin", Object: "admin", Action: "delete"},
		// admin：租户/用户管理。
		{Role: "admin", Object: "tenant", Action: "get"},
		{Role: "admin", Object: "tenant", Action: "post"},
		{Role: "admin", Object: "tenant", Action: "put"},
		{Role: "admin", Object: "tenant", Action: "delete"},
		{Role: "admin", Object: "tenant", Action: "list"},
		{Role: "admin", Object: "tenant", Action: "write"},
		{Role: "admin", Object: "user", Action: "get"},
		{Role: "admin", Object: "user", Action: "post"},
		{Role: "admin", Object: "user", Action: "put"},
		{Role: "admin", Object: "user", Action: "delete"},
		{Role: "admin", Object: "user", Action: "list"},
		{Role: "admin", Object: "user", Action: "write"},
		// admin：菜单/权限管理（新增管理域）。动作六元组（get/post/put/delete/
		// list/write）：REST 归一化为 HTTP 动词小写（DefaultHTTPAction），gRPC 归一化为
		// get/list/write（DefaultGRPCAction，Create/Update→write）——双协议同源全放行。
		{Role: "admin", Object: "menu", Action: "get"},
		{Role: "admin", Object: "menu", Action: "post"},
		{Role: "admin", Object: "menu", Action: "put"},
		{Role: "admin", Object: "menu", Action: "delete"},
		{Role: "admin", Object: "menu", Action: "list"},
		{Role: "admin", Object: "menu", Action: "write"},
		{Role: "admin", Object: "permission", Action: "get"},
		{Role: "admin", Object: "permission", Action: "post"},
		{Role: "admin", Object: "permission", Action: "put"},
		{Role: "admin", Object: "permission", Action: "delete"},
		{Role: "admin", Object: "permission", Action: "list"},
		{Role: "admin", Object: "permission", Action: "write"},
		// viewer：只读（存量）。
		{Role: "viewer", Object: "secret", Action: "get"},
		{Role: "viewer", Object: "secret", Action: "list"},
		{Role: "viewer", Object: "auth", Action: "get"},
		{Role: "viewer", Object: "user", Action: "get"},
		{Role: "viewer", Object: "user", Action: "list"},
		// viewer：菜单/权限只读（前端渲染可见性；不持有写动作）。
		{Role: "viewer", Object: "menu", Action: "get"},
		{Role: "viewer", Object: "menu", Action: "list"},
		{Role: "viewer", Object: "permission", Action: "get"},
		{Role: "viewer", Object: "permission", Action: "list"},
		// admin：字典管理。dict_type/dict_entry 同款六元组（REST HTTP 动词
		// 小写 + gRPC get/list/write 双协议全放行）。
		{Role: "admin", Object: "dict_type", Action: "get"},
		{Role: "admin", Object: "dict_type", Action: "post"},
		{Role: "admin", Object: "dict_type", Action: "put"},
		{Role: "admin", Object: "dict_type", Action: "delete"},
		{Role: "admin", Object: "dict_type", Action: "list"},
		{Role: "admin", Object: "dict_type", Action: "write"},
		{Role: "admin", Object: "dict_entry", Action: "get"},
		{Role: "admin", Object: "dict_entry", Action: "post"},
		{Role: "admin", Object: "dict_entry", Action: "put"},
		{Role: "admin", Object: "dict_entry", Action: "delete"},
		{Role: "admin", Object: "dict_entry", Action: "list"},
		{Role: "admin", Object: "dict_entry", Action: "write"},
		// viewer：字典只读（业务数据读取开放给登录用户）。
		{Role: "viewer", Object: "dict_type", Action: "get"},
		{Role: "viewer", Object: "dict_type", Action: "list"},
		{Role: "viewer", Object: "dict_entry", Action: "get"},
		{Role: "viewer", Object: "dict_entry", Action: "list"},
		// admin：语言管理。object 归一化：REST /v1/language →
		// DefaultHTTPObject="language"；gRPC LanguageService/* →
		// DefaultGRPCObject="language"（去 Service 后缀）——双协议同源。
		{Role: "admin", Object: "language", Action: "get"},
		{Role: "admin", Object: "language", Action: "post"},
		{Role: "admin", Object: "language", Action: "put"},
		{Role: "admin", Object: "language", Action: "delete"},
		{Role: "admin", Object: "language", Action: "list"},
		{Role: "admin", Object: "language", Action: "write"},
		// viewer：语言只读（语言是平台级基础数据，登录用户可读）。
		{Role: "viewer", Object: "language", Action: "get"},
		{Role: "viewer", Object: "language", Action: "list"},
		// 管理面聚合（AdminPortalService）：object 用 **admin_portal**
		// （自定义 resolver 产出，见 handler/gin/admin_portal.go）——**不能用
		// "admin"**：/admin/components 的管理面组件目录也归一化为 "admin"，
		// 给 viewer 开 admin:get 会连带放开它（实测回归：TestAdmin_Forbidden
		// 由 403 变 200）。独立 object 使导航/权限码的只读开放与组件目录的
		// admin 专属隔离。
		{Role: "admin", Object: "admin_portal", Action: "get"},
		{Role: "admin", Object: "admin_portal", Action: "list"},
		// viewer 需拉导航/权限码（前端初始化），故只读开放。
		{Role: "viewer", Object: "admin_portal", Action: "get"},
		{Role: "viewer", Object: "admin_portal", Action: "list"},
		// 缓存监控（RedisCacheMonitorService）：admin 专属运维接口。
		{Role: "admin", Object: "redis-cache-monitor", Action: "get"},
		{Role: "admin", Object: "redis-cache-monitor", Action: "list"},
		// admin：文件管理。同款六元组（REST HTTP 动词小写 + gRPC
		// get/list/write 双协议全放行；DefaultGRPCObject("FileService/...")="file"）。
		{Role: "admin", Object: "file", Action: "get"},
		{Role: "admin", Object: "file", Action: "post"},
		{Role: "admin", Object: "file", Action: "delete"},
		{Role: "admin", Object: "file", Action: "list"},
		{Role: "admin", Object: "file", Action: "write"},
		// viewer：文件只读（上传/删除仅 admin）。
		{Role: "viewer", Object: "file", Action: "get"},
		{Role: "viewer", Object: "file", Action: "list"},
		// admin：审计查询（审计数据敏感仅 admin；REST /v1/audit 与 gRPC
		// AuditService 同源归一化 "audit"）。
		{Role: "admin", Object: "audit", Action: "get"},
		{Role: "admin", Object: "audit", Action: "list"},
	}
	for i := range policies {
		p := policies[i]
		p.ID = p.Role + ":" + p.Object + ":" + p.Action
		if err := repos.RolePolicy.Create(ctx, &p); err != nil && err != store.ErrConflict {
			return err
		}
	}
	return nil
}
