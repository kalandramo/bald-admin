-- ============================================================================
-- 菜单导航数据回填(menu-nav-backfill)
--
-- 目标:让 AdminPortal 动态导航(GET /admin/v1/initial-context、/admin/v1/routes)
-- 真正接管前端导航。前端装配器(backend 对应 frontend/src/router/dynamic.ts)
-- 要求每个菜单节点都有可解析的 component,否则整体回退静态路由——本回填就是
-- 把种子数据补成「可解析且与前端真实路由一致」。
--
-- ★ 种子已同步(internal/bootstrap/seeddata/seeddata.go,与本脚本内容一致):
--   - 默认运行模式是 SQLite **内存库**(每次启动重建+重跑种子),无需本脚本;
--   - 本脚本用于**存量文件库/生产库**:种子 Create-skip 只补缺不覆盖,
--     既有行(路径/组件/图标)的修正只能靠本脚本;DELETE 的 dashboard 行
--     新种子也不再插入,不会复活。
--
-- 可见性链(portal.GetNavigation):
--   用户角色 → roles.perms(权限码 CSV) → permissions.menu_ids(菜单 ID CSV) → menus
-- 只有被权限点关联到的菜单可见;父不可见则子提升为根;BUTTON 过滤;
-- status 空串或 'ON' 放行。故本脚本同时做四件事:
--   1) 删除与前端常驻路由重复的仪表盘种子;
--   2) 既有菜单行对齐前端真实路由(path/component/icon/name/type);
--   3) 补齐缺失页面与目录的菜单行(与前端静态 dynamicRoutes 一一对应);
--   4) 补权限点行(menu_ids 关联)并给 admin 追加权限码。
--
-- viewer 角色刻意不动:其导航为空 → 前端回退静态路由,与现状一致。
--
-- 方言:默认引擎 sqlite(双引号标识符、|| 串接、CURRENT_TIMESTAMP)。
-- MySQL:把 "order" 换成 `order`,|| 换 CONCAT(a, b);Postgres:原样可用。
-- 可重复执行性:DELETE/UPDATE 幂等;INSERT 无防重(重跑会撞主键,属预期)。
-- 生效方式:菜单每次请求实时读库,无需重启;前端点「刷新导航」或重新登录即切换。
-- ============================================================================

-- ========== 1. 删除与常驻路由重复的仪表盘种子 ==========
-- /dashboard 已是前端 constantRoutes(首页,affix 固定标签),种子目录会造成
-- 侧边栏出现两份仪表盘。两个 ID 均无权限点引用(已核对 seeddata.go),可安全删。
DELETE FROM menus WHERE id IN ('menu-dashboard', 'menu-dashboard-overview');

-- ========== 2. 既有菜单行对齐前端真实路由(保留 ID,权限点引用不断) ==========
-- 原种子把 8 个页面全挂在 menu-system 下且路径(/tenant、/user…)与前端实际
-- 路由(/tenants/index…)不一致。此处把单页级目录提升为顶层目录。
UPDATE menus SET type='CATALOG', name='Tenants', path='/tenants', component='', title='租户管理', icon='OfficeBuilding', "order"=10, status='ON', parent_id='' WHERE id='menu-tenant';
UPDATE menus SET type='CATALOG', name='Users', path='/users', component='', title='用户管理', icon='User', "order"=20, status='ON', parent_id='' WHERE id='menu-user';
UPDATE menus SET type='CATALOG', name='Dicts', path='/dicts', component='', title='字典管理', icon='Collection', "order"=40, status='ON', parent_id='' WHERE id='menu-dict';
UPDATE menus SET type='CATALOG', name='Files', path='/files', component='', title='文件管理', icon='Folder', "order"=50, status='ON', parent_id='' WHERE id='menu-file';
UPDATE menus SET type='CATALOG', name='Audits', path='/audits', component='', title='审计日志', icon='Document', "order"=60, status='ON', parent_id='' WHERE id='menu-audit';

-- 系统管理目录:icon 换 Element Plus 名(PascalCase;原 lucide:* 前端不消费),order 提前
UPDATE menus SET type='CATALOG', name='System', path='/system', component='', title='系统管理', icon='Setting', "order"=30, status='ON', parent_id='' WHERE id='menu-system';

-- 既有三个系统子页:路径/组件对齐前端实际路由(机密管理页为本轮前端新增)
UPDATE menus SET type='MENU', name='SystemMenus', path='/system/menus', component='system/menus/index.vue', title='菜单管理', icon='Menu', "order"=1, status='ON', parent_id='menu-system' WHERE id='menu-menu';
UPDATE menus SET type='MENU', name='SystemPermissions', path='/system/permissions', component='system/permissions/index.vue', title='权限管理', icon='Lock', "order"=2, status='ON', parent_id='menu-system' WHERE id='menu-permission';
UPDATE menus SET type='MENU', name='SystemSecrets', path='/system/secrets', component='system/secrets/index.vue', title='机密管理', icon='Key', "order"=3, status='ON', parent_id='menu-system' WHERE id='menu-secret';
-- menu-secret-delete(BUTTON)不动:导航过滤按钮,secret:delete 权限码仍引用它

-- ========== 3. 新增菜单行(与前端静态 dynamicRoutes 一一对应) ==========
INSERT INTO menus (id, parent_id, type, name, path, component, title, icon, "order", status, remark, created_at, updated_at) VALUES
-- 各目录的列表子页
('menu-tenants-index', 'menu-tenant', 'MENU', 'TenantsIndex', '/tenants/index', 'tenants/index.vue', '租户列表', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-users-index', 'menu-user', 'MENU', 'UsersIndex', '/users/index', 'users/index.vue', '用户列表', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-dicts-index', 'menu-dict', 'MENU', 'DictsIndex', '/dicts/index', 'dicts/index.vue', '字典列表', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-files-index', 'menu-file', 'MENU', 'FilesIndex', '/files/index', 'files/index.vue', '文件列表', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-audits-index', 'menu-audit', 'MENU', 'AuditsIndex', '/audits/index', 'audits/index.vue', '日志查询', 'Search', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 系统管理补充子页(语言管理、缓存监控)
('menu-system-languages', 'menu-system', 'MENU', 'SystemLanguages', '/system/languages', 'system/languages/index.vue', '语言管理', 'Notification', 4, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-system-cache-monitor', 'menu-system', 'MENU', 'SystemCacheMonitor', '/system/cache-monitor', 'system/cache-monitor/index.vue', '缓存监控', 'Odometer', 5, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 组织架构
('menu-org', '', 'CATALOG', 'Org', '/org', '', '组织架构', 'OfficeBuilding', 70, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-org-index', 'menu-org', 'MENU', 'OrgUnits', '/org/index', 'org/index.vue', '组织单元', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-org-positions', 'menu-org', 'MENU', 'OrgPositions', '/org/positions', 'org/positions/index.vue', '岗位管理', 'Postcard', 2, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 套餐配额(gin 面 /v1/plans 系列)
('menu-plans', '', 'CATALOG', 'Plans', '/plans', '', '套餐配额', 'Goods', 80, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-plans-index', 'menu-plans', 'MENU', 'PlansIndex', '/plans/index', 'plans/index.vue', '套餐管理', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-plans-modules', 'menu-plans', 'MENU', 'PlanModules', '/plans/modules', 'plans/modules/index.vue', '套餐模块', 'Grid', 2, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-plans-quotas', 'menu-plans', 'MENU', 'PlanQuotas', '/plans/quotas', 'plans/quotas/index.vue', '套餐配额', 'Histogram', 3, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 身份凭证(gin 面 /v1/credentials、/v1/login-policies)
('menu-identity', '', 'CATALOG', 'Identity', '/identity', '', '身份凭证', 'Key', 90, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-identity-credentials', 'menu-identity', 'MENU', 'IdentityCredentials', '/identity/credentials', 'identity/credentials/index.vue', '用户凭证', 'Postcard', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-identity-policies', 'menu-identity', 'MENU', 'IdentityPolicies', '/identity/policies', 'identity/policies/index.vue', '登录策略', 'Lock', 2, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 多因素认证(gin 面 /v1/mfa 系列)
('menu-mfa', '', 'CATALOG', 'MFA', '/mfa', '', '多因素认证', 'Lock', 100, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-mfa-index', 'menu-mfa', 'MENU', 'MFAIndex', '/mfa/index', 'mfa/index.vue', 'MFA 设置', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 站内消息(gin 面 /v1/messages、/v1/inbox)
('menu-messages', '', 'CATALOG', 'Messages', '/messages', '', '站内消息', 'ChatDotRound', 110, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-messages-index', 'menu-messages', 'MENU', 'MessagesIndex', '/messages/index', 'messages/index.vue', '消息管理', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-messages-inbox', 'menu-messages', 'MENU', 'MessagesInbox', '/messages/inbox', 'messages/inbox.vue', '我的收件箱', 'Message', 2, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
-- 任务调度(gin 面 /v1/tasks)
('menu-tasks', '', 'CATALOG', 'Tasks', '/tasks', '', '任务调度', 'Timer', 120, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('menu-tasks-index', 'menu-tasks', 'MENU', 'TasksIndex', '/tasks/index', 'tasks/index.vue', '任务列表', 'List', 1, 'ON', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- ========== 4. 既有权限点扩菜单关联(menu_ids 追加新页) ==========
UPDATE permissions SET menu_ids='menu-tenant,menu-tenants-index' WHERE id='tenant:list';
UPDATE permissions SET menu_ids='menu-user,menu-users-index' WHERE id='user:list';
UPDATE permissions SET menu_ids='menu-system,menu-menu' WHERE id='menu:list';
UPDATE permissions SET menu_ids='menu-dict,menu-dicts-index' WHERE id='dict_type:list';
UPDATE permissions SET menu_ids='menu-dict,menu-dicts-index' WHERE id='dict_entry:list';
UPDATE permissions SET menu_ids='menu-file,menu-files-index' WHERE id='file:list';
UPDATE permissions SET menu_ids='menu-audit,menu-audits-index' WHERE id='audit:list';
-- permission:list→menu-permission、secret:list→menu-secret 已正确,不动
-- (menu-system 目录的可见性由 menu:list 承载)

-- ========== 5. 新增权限点(新页面 → 菜单可见性关联) ==========
INSERT INTO permissions (id, name, menu_ids, remark, created_at, updated_at) VALUES
('org_unit:list', '列出组织单元', 'menu-org,menu-org-index', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('position:list', '列出岗位', 'menu-org-positions', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('language:list', '列出语言', 'menu-system-languages', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('cache_monitor:list', '缓存监控', 'menu-system-cache-monitor', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('credential:list', '列出用户凭证', 'menu-identity,menu-identity-credentials', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('login_policy:list', '列出登录策略', 'menu-identity-policies', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('plan:list', '列出套餐', 'menu-plans,menu-plans-index', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('plan_module:list', '列出套餐模块', 'menu-plans-modules', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('plan_quota:list', '列出套餐配额', 'menu-plans-quotas', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('mfa:manage', 'MFA 自助管理', 'menu-mfa,menu-mfa-index', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('message:list', '列出站内消息', 'menu-messages,menu-messages-index', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('inbox:list', '我的收件箱', 'menu-messages-inbox', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('task:list', '列出任务', 'menu-tasks,menu-tasks-index', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- ========== 6. admin 角色追加权限码 ==========
-- 追加的是「可见性码」(权限点注册表的元数据),不改变 casbin 授权——
-- 各域 API 授权仍由 role_policies(casbin p 行)决定。防重跑双写:
-- 以 task:list 为哨兵,已追加过则跳过。
UPDATE roles SET perms = perms
  || ',secret:list,tenant:list,user:list,menu:list,permission:list'
  || ',dict_type:list,dict_entry:list,file:list,audit:list'
  || ',org_unit:list,position:list,language:list,cache_monitor:list'
  || ',credential:list,login_policy:list'
  || ',plan:list,plan_module:list,plan_quota:list'
  || ',mfa:manage,message:list,inbox:list,task:list'
WHERE id='admin' AND perms NOT LIKE '%task:list%';

-- ============================================================================
-- 执行后自检:
--   1) 菜单总数应为 34(原 12 删 2 增 24,与新种子一致):
--      SELECT count(*) FROM menus;
--   2) 不允许存在缺组件的可见页面(前端装配器会因此整体回退静态路由):
--      SELECT id, path FROM menus WHERE type='MENU' AND (component='' OR component IS NULL);
--   3) admin 权限码包含全部导航码:
--      SELECT perms FROM roles WHERE id='admin';
--   4) 端到端:登录 admin → GET /admin/v1/initial-context 应返回完整菜单树
--      与权限码;前端「用户菜单 → 刷新导航」一键切换(或重新登录)。
-- ============================================================================
