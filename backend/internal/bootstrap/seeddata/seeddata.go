// Package seeddata 写入 MVP 初始业务数据（租户/用户/角色/字典等种子）。
//
// S4 从 bootstrap 拆出：种子是**业务数据**而非装配胶水，独立成包后
// bootstrap 只保留桥接与构造职责。行为与原 bootstrap.seed/seedPolicies 一致。
package seeddata

import (
	"context"

	"github.com/kalandramo/bald/store"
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
		// admin Perms 含两类码：call 授权码（grpc-gw 面调用）+ 导航可见性码
		// （permission 注册表的 MenuIDs 关联，见下方 perms 种子与菜单导航回填）。
		{ID: "admin", Perms: "secret:get,secret:delete,auth:get," +
			"SecretService.GetSecret:call,SecretService.DeleteSecret:call,UserService.ListUsers:call,AuthService.WhoAmI:call," +
			// 导航可见性码：与菜单种子的页面一一对应（见 menus 种子）。
			"secret:list,tenant:list,user:list,menu:list,permission:list," +
			"dict_type:list,dict_entry:list,file:list,audit:list," +
			"org_unit:list,position:list,language:list,cache_monitor:list," +
			"credential:list,login_policy:list," +
			"plan:list,plan_module:list,plan_quota:list," +
			"mfa:manage,message:list,inbox:list,task:list"},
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
	// 菜单种子（12 目录 + 21 页面 + 1 按钮）：与前端静态路由（frontend/src/router
	// /index.ts dynamicRoutes）一一对应——path/component/icon 是前端动态导航
	// （AdminPortalService.GetInitialContext → buildRoutesFromMenus）的解析依据：
	// component 必须是 frontend/src/pages 下的真实页面路径，icon 用 Element Plus
	// 图标名（PascalCase）。树形 ParentID 显式编死，Order 控制展示顺序。
	// 仪表盘不再种子化：/dashboard 是前端常驻路由（constantRoutes），种子目录会
	// 让侧边栏出现两份首页。
	menus := []*authmodel.Menu{
		// 租户 / 用户 / 字典 / 文件 / 审计：顶层单页目录
		{ID: "menu-tenant", Type: "CATALOG", Name: "Tenants", Path: "/tenants", Title: "租户管理", Icon: "OfficeBuilding", Order: 10, Status: "ON"},
		{ID: "menu-user", Type: "CATALOG", Name: "Users", Path: "/users", Title: "用户管理", Icon: "User", Order: 20, Status: "ON"},
		{ID: "menu-system", Type: "CATALOG", Name: "System", Path: "/system", Title: "系统管理", Icon: "Setting", Order: 30, Status: "ON"},
		{ID: "menu-dict", Type: "CATALOG", Name: "Dicts", Path: "/dicts", Title: "字典管理", Icon: "Collection", Order: 40, Status: "ON"},
		{ID: "menu-file", Type: "CATALOG", Name: "Files", Path: "/files", Title: "文件管理", Icon: "Folder", Order: 50, Status: "ON"},
		{ID: "menu-audit", Type: "CATALOG", Name: "Audits", Path: "/audits", Title: "审计日志", Icon: "Document", Order: 60, Status: "ON"},
		// 组织架构
		{ID: "menu-org", Type: "CATALOG", Name: "Org", Path: "/org", Title: "组织架构", Icon: "OfficeBuilding", Order: 70, Status: "ON"},
		{ID: "menu-org-index", ParentID: "menu-org", Type: "MENU", Name: "OrgUnits", Path: "/org/index", Component: "org/index.vue", Title: "组织单元", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-org-positions", ParentID: "menu-org", Type: "MENU", Name: "OrgPositions", Path: "/org/positions", Component: "org/positions/index.vue", Title: "岗位管理", Icon: "Postcard", Order: 2, Status: "ON"},
		// 套餐配额（gin 面 /v1/plans 系列）
		{ID: "menu-plans", Type: "CATALOG", Name: "Plans", Path: "/plans", Title: "套餐配额", Icon: "Goods", Order: 80, Status: "ON"},
		{ID: "menu-plans-index", ParentID: "menu-plans", Type: "MENU", Name: "PlansIndex", Path: "/plans/index", Component: "plans/index.vue", Title: "套餐管理", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-plans-modules", ParentID: "menu-plans", Type: "MENU", Name: "PlanModules", Path: "/plans/modules", Component: "plans/modules/index.vue", Title: "套餐模块", Icon: "Grid", Order: 2, Status: "ON"},
		{ID: "menu-plans-quotas", ParentID: "menu-plans", Type: "MENU", Name: "PlanQuotas", Path: "/plans/quotas", Component: "plans/quotas/index.vue", Title: "套餐配额", Icon: "Histogram", Order: 3, Status: "ON"},
		// 身份凭证（gin 面 /v1/credentials、/v1/login-policies）
		{ID: "menu-identity", Type: "CATALOG", Name: "Identity", Path: "/identity", Title: "身份凭证", Icon: "Key", Order: 90, Status: "ON"},
		{ID: "menu-identity-credentials", ParentID: "menu-identity", Type: "MENU", Name: "IdentityCredentials", Path: "/identity/credentials", Component: "identity/credentials/index.vue", Title: "用户凭证", Icon: "Postcard", Order: 1, Status: "ON"},
		{ID: "menu-identity-policies", ParentID: "menu-identity", Type: "MENU", Name: "IdentityPolicies", Path: "/identity/policies", Component: "identity/policies/index.vue", Title: "登录策略", Icon: "Lock", Order: 2, Status: "ON"},
		// 多因素认证（gin 面 /v1/mfa 系列）
		{ID: "menu-mfa", Type: "CATALOG", Name: "MFA", Path: "/mfa", Title: "多因素认证", Icon: "Lock", Order: 100, Status: "ON"},
		{ID: "menu-mfa-index", ParentID: "menu-mfa", Type: "MENU", Name: "MFAIndex", Path: "/mfa/index", Component: "mfa/index.vue", Title: "MFA 设置", Icon: "List", Order: 1, Status: "ON"},
		// 站内消息（gin 面 /v1/messages、/v1/inbox）
		{ID: "menu-messages", Type: "CATALOG", Name: "Messages", Path: "/messages", Title: "站内消息", Icon: "ChatDotRound", Order: 110, Status: "ON"},
		{ID: "menu-messages-index", ParentID: "menu-messages", Type: "MENU", Name: "MessagesIndex", Path: "/messages/index", Component: "messages/index.vue", Title: "消息管理", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-messages-inbox", ParentID: "menu-messages", Type: "MENU", Name: "MessagesInbox", Path: "/messages/inbox", Component: "messages/inbox.vue", Title: "我的收件箱", Icon: "Message", Order: 2, Status: "ON"},
		// 任务调度（gin 面 /v1/tasks）
		{ID: "menu-tasks", Type: "CATALOG", Name: "Tasks", Path: "/tasks", Title: "任务调度", Icon: "Timer", Order: 120, Status: "ON"},
		{ID: "menu-tasks-index", ParentID: "menu-tasks", Type: "MENU", Name: "TasksIndex", Path: "/tasks/index", Component: "tasks/index.vue", Title: "任务列表", Icon: "List", Order: 1, Status: "ON"},
		// 各目录的列表子页
		{ID: "menu-tenants-index", ParentID: "menu-tenant", Type: "MENU", Name: "TenantsIndex", Path: "/tenants/index", Component: "tenants/index.vue", Title: "租户列表", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-users-index", ParentID: "menu-user", Type: "MENU", Name: "UsersIndex", Path: "/users/index", Component: "users/index.vue", Title: "用户列表", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-dicts-index", ParentID: "menu-dict", Type: "MENU", Name: "DictsIndex", Path: "/dicts/index", Component: "dicts/index.vue", Title: "字典列表", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-files-index", ParentID: "menu-file", Type: "MENU", Name: "FilesIndex", Path: "/files/index", Component: "files/index.vue", Title: "文件列表", Icon: "List", Order: 1, Status: "ON"},
		{ID: "menu-audits-index", ParentID: "menu-audit", Type: "MENU", Name: "AuditsIndex", Path: "/audits/index", Component: "audits/index.vue", Title: "日志查询", Icon: "Search", Order: 1, Status: "ON"},
		// 系统管理子页（5 个）
		{ID: "menu-menu", ParentID: "menu-system", Type: "MENU", Name: "SystemMenus", Path: "/system/menus", Component: "system/menus/index.vue", Title: "菜单管理", Icon: "Menu", Order: 1, Status: "ON"},
		{ID: "menu-permission", ParentID: "menu-system", Type: "MENU", Name: "SystemPermissions", Path: "/system/permissions", Component: "system/permissions/index.vue", Title: "权限管理", Icon: "Lock", Order: 2, Status: "ON"},
		{ID: "menu-secret", ParentID: "menu-system", Type: "MENU", Name: "SystemSecrets", Path: "/system/secrets", Component: "system/secrets/index.vue", Title: "机密管理", Icon: "Key", Order: 3, Status: "ON"},
		{ID: "menu-system-languages", ParentID: "menu-system", Type: "MENU", Name: "SystemLanguages", Path: "/system/languages", Component: "system/languages/index.vue", Title: "语言管理", Icon: "Notification", Order: 4, Status: "ON"},
		{ID: "menu-system-cache-monitor", ParentID: "menu-system", Type: "MENU", Name: "SystemCacheMonitor", Path: "/system/cache-monitor", Component: "system/cache-monitor/index.vue", Title: "缓存监控", Icon: "Odometer", Order: 5, Status: "ON"},
		// 按钮级数据操作权限（导航过滤 BUTTON，secret:delete 权限码仍引用它）
		{ID: "menu-secret-delete", ParentID: "menu-secret", Type: "BUTTON", Name: "DeleteSecret", Path: "secret:delete", Title: "删除机密", Order: 1, Status: "ON"},
	}
	for _, m := range menus {
		if err := repos.Menu.Create(ctx, m); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 权限点种子（注册表 + 菜单可见性关联；未注册的权限码仍可被 Role.Perms
	// 引用——本表是元数据，非授权判定依据）。menu_ids 与菜单种子的目录/页面
	// 对应：目录与其子页一并关联，保证动态导航的父链可见。
	perms := []*authmodel.Permission{
		{ID: "auth:get", Name: "访问认证接口"},
		{ID: "secret:list", Name: "列出机密", MenuIDs: "menu-secret"},
		{ID: "secret:delete", Name: "删除机密", MenuIDs: "menu-secret-delete"},
		{ID: "tenant:list", Name: "列出租户", MenuIDs: "menu-tenant,menu-tenants-index"},
		{ID: "user:list", Name: "列出用户", MenuIDs: "menu-user,menu-users-index"},
		{ID: "menu:list", Name: "列出菜单", MenuIDs: "menu-system,menu-menu"},
		{ID: "permission:list", Name: "列出权限", MenuIDs: "menu-permission"},
		{ID: "dict_type:list", Name: "列出字典类型", MenuIDs: "menu-dict,menu-dicts-index"},
		{ID: "dict_entry:list", Name: "列出字典项", MenuIDs: "menu-dict,menu-dicts-index"},
		{ID: "file:list", Name: "列出文件", MenuIDs: "menu-file,menu-files-index"},
		{ID: "audit:list", Name: "查询审计日志", MenuIDs: "menu-audit,menu-audits-index"},
		// 新增页面（组织架构/系统子页/套餐/身份凭证/MFA/消息/任务）的可见性关联
		{ID: "org_unit:list", Name: "列出组织单元", MenuIDs: "menu-org,menu-org-index"},
		{ID: "position:list", Name: "列出岗位", MenuIDs: "menu-org-positions"},
		{ID: "language:list", Name: "列出语言", MenuIDs: "menu-system-languages"},
		{ID: "cache_monitor:list", Name: "缓存监控", MenuIDs: "menu-system-cache-monitor"},
		{ID: "credential:list", Name: "列出用户凭证", MenuIDs: "menu-identity,menu-identity-credentials"},
		{ID: "login_policy:list", Name: "列出登录策略", MenuIDs: "menu-identity-policies"},
		{ID: "plan:list", Name: "列出套餐", MenuIDs: "menu-plans,menu-plans-index"},
		{ID: "plan_module:list", Name: "列出套餐模块", MenuIDs: "menu-plans-modules"},
		{ID: "plan_quota:list", Name: "列出套餐配额", MenuIDs: "menu-plans-quotas"},
		{ID: "mfa:manage", Name: "MFA 自助管理", MenuIDs: "menu-mfa,menu-mfa-index"},
		{ID: "message:list", Name: "列出站内消息", MenuIDs: "menu-messages,menu-messages-index"},
		{ID: "inbox:list", Name: "我的收件箱", MenuIDs: "menu-messages-inbox"},
		{ID: "task:list", Name: "列出任务", MenuIDs: "menu-tasks,menu-tasks-index"},
	}
	for _, p := range perms {
		if err := repos.Permission.Create(ctx, p); err != nil && err != store.ErrConflict {
			return err
		}
	}
	// 字典种子（3 组类型 + 8 条条目）。字典是租户级业务数据，种子归属 t-default
	// ——租户字段由实体显式携带（启动 ctx 无租户 claims，injectWriteTenant 跳过
	// 注入，与 Secret 种子同构）。
	// Enabled 必须显式写 true：它是非指针 bool，零值是 false，而 protojson 对
	// false 会**省略**字段——漏写等于给所有客户端（含前端）一份「全部停用」的
	// 字典，且看不到任何错误（2026-12-14 联调实测：种子的 3 组类型与 8 条条目
	// 全部 enabled 缺失，新建的却是 true）。判据：TestSeedDictEnabledByDefault。
	dictTypes := dictSeedTypes()
	for _, t := range dictTypes {
		if err := repos.DictType.Create(ctx, t); err != nil && err != store.ErrConflict {
			return err
		}
	}
	dictEntries := dictSeedEntries()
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

// dictSeedTypes / dictSeedEntries 是字典种子的**纯数据**（无 IO），从 Bootstrap
// 里提出来是为了让判据能直接遍历断言，而不必真起一个库。
//
// 两条不变量（判据：TestDictSeedEnabledByDefault）：
//   - 每组的 Enabled 必须**显式**写：它是非指针 bool，零值为 false，而 protojson
//     对 false 会省略字段——漏写等于给所有客户端一份「全部停用」的字典，且没有
//     任何错误提示（2026-12-14 联调实测：3 组类型 + 8 条条目全部缺 enabled，
//     而新建的条目却是 true，两份数据在同一条契约下的表现不一致）。
//   - 条目里要有**至少一条停用态**样本，否则页面与契约的停用分支永远没有真实
//     数据走过。
func dictSeedTypes() []*authmodel.DictType {
	return []*authmodel.DictType{
		{ID: "gender", TenantID: "t-default", TypeName: "性别", SortOrder: 1, Enabled: true},
		{ID: "status", TenantID: "t-default", TypeName: "状态", SortOrder: 2, Enabled: true},
		{ID: "yes_no", TenantID: "t-default", TypeName: "是否", SortOrder: 3, Enabled: true},
	}
}

func dictSeedEntries() []*authmodel.DictEntry {
	num1, num2, num3 := int32(1), int32(2), int32(3)
	return []*authmodel.DictEntry{
		{ID: "gender:male", TenantID: "t-default", TypeCode: "gender", Value: "male", Label: "男", SortOrder: 1, Enabled: true},
		{ID: "gender:female", TenantID: "t-default", TypeCode: "gender", Value: "female", Label: "女", SortOrder: 2, Enabled: true},
		{ID: "gender:unknown", TenantID: "t-default", TypeCode: "gender", Value: "unknown", Label: "未知", Numeric: &num3, SortOrder: 3, Enabled: true},
		{ID: "status:on", TenantID: "t-default", TypeCode: "status", Value: "on", Label: "启用", Numeric: &num1, SortOrder: 1, Enabled: true},
		{ID: "status:off", TenantID: "t-default", TypeCode: "status", Value: "off", Label: "禁用", Numeric: &num2, SortOrder: 2, Enabled: true},
		{ID: "status:frozen", TenantID: "t-default", TypeCode: "status", Value: "frozen", Label: "冻结", Numeric: &num3, SortOrder: 3, Enabled: false},
		{ID: "yes_no:y", TenantID: "t-default", TypeCode: "yes_no", Value: "y", Label: "是", Numeric: &num1, SortOrder: 1, Enabled: true},
		{ID: "yes_no:n", TenantID: "t-default", TypeCode: "yes_no", Value: "n", Label: "否", Numeric: &num2, SortOrder: 2, Enabled: true},
	}
}
