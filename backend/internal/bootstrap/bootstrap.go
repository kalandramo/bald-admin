// Package bootstrap 负责桥接 bald 核心能力到本应用（认证 + 数据访问）。
//
// InitBridges 构造并保存：
//   - Authenticator：来自 bald-authn-jwt（HMAC 对称，MVP）；
//   - Authorizer：RBAC，角色→权限为静态策略，subject→角色从 store(User) 加载；
//   - DB / UserStore / RoleStore：bald-store-gorm 接入（SQLite 内存库）。
//
// server 层装配中间件/gRPC service 时引用这些包级变量。
package bootstrap

import (
	"context"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"

	authnjwt "github.com/kalandramo/bald/contrib/authn-jwt"
	authzcasbin "github.com/kalandramo/bald/contrib/authz-casbin"
	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/log"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
	"github.com/kalandramo/bald/pkg/contextx"
	"github.com/kalandramo/bald/pkg/store"
	goredis "github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"

	bootstrapv1 "github.com/kalandramo/bald/bconf/gen/go/bootstrap/v1"
	"github.com/kalandramo/bald/cache"
	s3oss "github.com/kalandramo/bald/oss/s3"

	"github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/file/filestore"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	"github.com/kalandramo/bald-admin/internal/security/audit/sqlaudit"
	appauthz "github.com/kalandramo/bald-admin/internal/security/authz"
	casbinauthz "github.com/kalandramo/bald-admin/internal/security/casbin"
	"github.com/kalandramo/bald-admin/internal/security/token"
)

// Authenticator 登录令牌校验器（来自 bald-authn-jwt，公钥验签实例）。
// 注入 gin/grpc 认证拦截器，仅持 RSA 公钥——无法伪造 token。
var Authenticator authn.Authenticator

// Signer 令牌签发器（来自 bald-authn-jwt，私钥签发实例）。
// 注入 auth biz 的 Login，独占 RSA 私钥；与 Authenticator 分离，实现签发/验签权解耦。
var Signer authnjwt.Signer

// Authorizer 授权器（casbin 桥接 authz.Authorizer 实现）。
var Authorizer authz.Authorizer

// grpcObjectAliases 是 gRPC 归一化名 → 策略 object 名的别名表。
//
// 为什么需要：传输中立归一化把 gRPC Service 名压成无分隔小写（DefaultGRPCObject：
// 取 Service 段、去 "Service" 后缀、ToLower），而 seedPolicies 的 object 沿用
// HTTP 路径段风格；casbin 精确匹配（r.obj == p.obj）下两者不等 → gRPC 面 403。
// 实测复现：OrgUnitService→"orgunit" vs 策略 "org-units"；DictTypeService→
// "dicttype" vs "dict_type"（dict 域 gRPC 面已挂载，缺别名即 403 静默失效）。
//
// **只列多词 service**——单词域（SecretService→"secret"、MenuService→"menu"、
// TenantService→"tenant"、UserService→"user"、PermissionService→"permission"、
// FileService→"file"、AuditService→"audit"、LanguageService→"language"）天然
// 与策略一致，不入表（避免冗余映射掩盖真实命名问题）。
//
// 未挂 gRPC 但 proto 已存在的域（adminportal / rediscachemonitor）提前入表，
// 防止「将来注册即中招」——有 e2e 的 object 命名不变量测试覆盖。
var grpcObjectAliases = map[string]string{
	"orgunit":           "org-units",
	"position":          "positions",
	"dicttype":          "dict_type",
	"dictentry":         "dict_entry",
	"adminportal":       "admin_portal",
	"rediscachemonitor": "redis-cache-monitor",
	// B 类批次 1：proto 已存在但未挂 gRPC，提前入表防「将来注册即 403」（同
	// adminportal / rediscachemonitor 先例）。与 gen domain 产出的
	// authz.ObjectAliases 逐字对齐。
	"permissiongroup":     "permission-groups",
	"policyevaluationlog": "policy-evaluation-logs",
	// B 类批次 2：plan/task 三件套 + 任务域。
	"plan":       "plans",
	"planmodule": "plan-modules",
	"planquota":  "plan-quotas",
	"task":       "tasks",
	// B 类批次 3：identity 四件套 + mfa（公开 service 虽不挂 authz，仍先入表
	// 防「将来注册 gRPC 即 403」；与 gen domain 产出的 alias 表逐字对齐）。
	"credential":     "credentials",
	"identitypublic": "credentials",
	"loginpolicy":    "login-policies",
	"mfapublic":      "mfa",
	// B 类批次 4：message 四件套 + auth 三 service。
	"message":         "messages",
	"messagecategory": "message-categories",
	"recipient":       "recipients",
	"authlogout":      "auth",
	"authtoken":       "auth",
	// authpublic 的 gen alias 指向 "login"（按首条路由 /v1/login 推导），但
	// 策略世界无 login object：公开服务不挂 authz，映射仅为将来 gRPC 预留，
	// 这里显式指向 auth（策略中存在的 object），避免埋空闸门。
	"authpublic": "auth",
}

// 注：装配层直接持有 Authenticator / Authorizer / Signer 的真实实例——
// 业务装配已移到 Run 期（InitBridges 之后），故不需要任何 lazy 适配器。

// TokenStore 是令牌服务端状态存储（吊销名单 + 刷新令牌）。
// 由 BeforeStart 装配（复用 RedisClient）；nil = 无 Redis，降级语义见各调用点。
var TokenStore token.Store

// policyReloader 是 casbin 策略热重载钩子。
//
// 策略快照在构造期一次性装载，运行期新增用户/改角色须重建才能生效（否则
// 新注册用户 whoami 恒 403）。重建由 security/authz.ReloadableAuthorizer
// 装饰器承担（重读 DB 后整体替换内层授权器）。
//
// 为什么经包级变量而非直接依赖：authbiz 已 import bootstrap，若再让 bootstrap
// 依赖 authbiz 会成环；而注册流程（在 authbiz）需要触发重载。包级函数钩子是
// 最小耦合的桥接（与 Signer/TokenStore 同款的包级桥接模式）。
var policyReloader func() error

// setPolicyReloader 由 main 装配时注入策略重载钩子（重建 casbin 策略快照）。
func setPolicyReloader(fn func() error) { policyReloader = fn }

// ReloadPolicies 触发策略热重载（用户/角色变更后调用）。
// 未注入钩子时为无操作（返回 nil）——保持既有测试零改动。
func ReloadPolicies() error {
	if policyReloader == nil {
		return nil
	}
	return policyReloader()
}

// evalRecorder 是策略评估日志的写入面（由 Authorizer 最外层的 RecordingAuthorizer
// 在**请求期**读取）。
//
// 为什么又是包级钩子（与 policyReloader 同款桥接）：写入面是 permgroup 域的 Biz，
// 而 permgroup 的测试文件已 import 本包取仓储聚合（repos_test.go 的
// LastRepositories）——bootstrap 反向 import permgroup 会在测试构建期成环
// （"import cycle not allowed in test"）。故由装配层注入（唯一调用点见
// cmd/bald-admin/app/assembly.go 的 SetEvalRecorder）。
//
// 未注入时装饰器纯透传：判定语义与接线前逐字一致，评估日志保持既有「读为主」形态。
//
// 存的是 getter 而非实例：写入面（permgroup 域 biz）在域 Wire 才构造，晚于
// InitBridges——传实例会把装配顺序焊死成依赖环，传 getter 则装饰器只在请求期解析。
var evalRecorder func() appauthz.EvaluationRecorder

// SetEvalRecorder 注入策略评估日志写入面的迟到取用函数（nil = 关闭记录）。
//
// 调用时机不敏感：Authorizer 装的是「读包级变量再调用」的闭包，故本函数在
// InitBridges 之后调用同样生效。与 policyReloader 同纪律——装配期注入一次，
// 运行期只读，不加锁。
//
// getter 返回 nil 接口是「暂不记录」的正规形态；持有可能是 nil 的 *Biz 指针时
// **必须先判空再返回**（typed-nil 装进接口后 != nil，会在写入时空指针解引用）。
func SetEvalRecorder(fn func() appauthz.EvaluationRecorder) { evalRecorder = fn }

// buildAuthorizer 从 DB 重建 casbin 授权器（策略真源 = RolePolicy 表 + User.Roles）。
// 供 main 装配 ReloadableAuthorizer 的 build 函数使用（InitBridges 内的首次构造
// 也走同一逻辑，保证首次与重载语义一致）。
//
// repos 由调用方显式传入——本函数不再读包级仓储变量。装配根的 reloadable
// 闭包捕获首次 InitBridges 返回的 repos（见 InitBridges），故重载读的是同一套仓储。
func buildAuthorizer(ctx context.Context, repos *Repositories) (authz.Authorizer, error) {
	// 系统级装载：策略/用户全量读取是跨租户视图（启动与热重载均无请求身份）。
	// v0.16.0 起 store 租户隔离 fail-closed（ctx 无租户值即 ErrMissingTenant），
	// 装载路径须显式声明平台级豁免——不是隐式回退，是明确的系统行为。
	ctx = contextx.WithPlatform(ctx)
	csv, err := loadPolicyCSV(ctx, repos)
	if err != nil {
		return nil, err
	}
	return casbinauthz.New(csv)
}

// DB 是应用主库（默认为 SQLite 内存库，经配置 database.sql 切换外部 PostgreSQL）。
var DB *gorm.DB

// RedisClient 是底层 go-redis 客户端（可空：nil 表示无 Redis 环境）。
// 供审计流等「需要原生 Redis 命令」的消费方复用同一真实连接：
// cache/redis 适配器不暴露底层 client（其 Close 亦不关闭 client），故由
// bootstrap 自行持有并管理生命周期。
var RedisClient goredis.UniversalClient

// RedisCache 是可选 Redis 缓存后端（Cache-Aside，cache/redis 适配器）。
// nil 表示无 Redis 环境，
// 调用方（缓存直连 store / 审计流降级）应降级。
var RedisCache cache.Cache

// S3Storage 是可选 S3 兼容对象存储后端（storage.s3 配置段构造，
// 文件模块消费）。SDK() 为 nil 表示未配置或构造失败，调用方应降级。
var S3Storage *s3oss.Storage

// ObjectStorageBridge 是文件模块实际消费的对象存储抽象。
//
// 由 WireStorage 按注入的后端类型填充（minio → MinioAdapter；s3 → S3Adapter），
// 吸收两者**签名差异**（minio 逐调用传 bucket，s3 构造期固定 bucket）。
// nil 表示未配置对象存储，file biz 判 nil 降级。
var ObjectStorageBridge filestore.ObjectStorage

// FileBucket 是文件模块使用的对象存储桶（业务自持配置段 file.bucket；
// bconf storage.minio 契约无 bucket 字段）。
var FileBucket string

// depsBootstrap 是 Configure 注入的框架契约配置（真实依赖段）。
// BeforeStart 完成配置 Unmarshal 后调用 Configure，InitBridges 消费；
// 未调用时保持既有行为（env 变量 + SQLite 内存库），既有测试零改动。
var depsBootstrap *bootstrapv1.BootstrapConfig

// Configure 注入真实依赖配置：框架契约段（database.sql / cache.redis / storage.minio /
// registry.nacos，经 baldconfig.Unmarshal 填充）与业务自持段 fileBucket（file.bucket）。
// 幂等覆盖，须在 InitBridges 之前调用。
func Configure(cfg *bootstrapv1.BootstrapConfig, fileBucket string) {
	depsBootstrap = cfg
	FileBucket = fileBucket
}

// Repositories 聚合 InitBridges 建立的业务仓储（，建议二）。
//
// 为什么不再用 26 个包级变量：包级 var 让「装配根」与「biz」都反向读取本包的
// 全局态——装配时机一变（构造期 vs 运行期）就产生「读到 nil」的时序耦合，测试
// 也无法并行（共享全局）。聚合为显式返回值后，仓储的所有权一望而知：
// InitBridges 建立 → 装配根持有 → 构造期注入 biz。
//
// 字段命名去 Store 后缀（repos.User 而非 repos.UserStore）——调用点已有变量名
// 表达类型语境，避免 stutter。
type Repositories struct {
	User       *store.Store[authmodel.User]
	Role       *store.Store[authmodel.Role]
	Secret     *store.Store[authmodel.Secret]
	Tenant     *store.Store[authmodel.Tenant]
	Menu       *store.Store[authmodel.Menu]       // 菜单树
	Permission *store.Store[authmodel.Permission] // 权限点注册表
	RolePolicy *store.Store[authmodel.RolePolicy] // casbin p 行数据化（策略装载真源）
	DictType   *store.Store[authmodel.DictType]
	DictEntry  *store.Store[authmodel.DictEntry]
	// 语言仓储（；平台级数据，无租户维度）。
	Language *store.Store[authmodel.Language]
	// 文件元数据仓储（MinIO 对象经 MinioStorage 桥接，元数据落本库）。
	File *store.Store[authmodel.File]
	// 审计日志仓储（查询面；写路径经 security/audit.StoreAuditor 落库，
	// 同表双通道：写走审计后端、读走本仓储）。
	Audit *store.Store[authmodel.AuditRecord]
	// 用户 MFA 因子仓储。
	MFAFactor *store.Store[authmodel.UserMFAFactor]
	// 用户凭证仓储。
	Credential *store.Store[authmodel.UserCredential]
	// 登录策略仓储。
	LoginPolicy *store.Store[authmodel.LoginPolicy]
	// 组织单元仓储（，树形）。
	OrgUnit *store.Store[authmodel.OrgUnit]
	// 职位仓储。
	Position *store.Store[authmodel.Position]
	// 任务定义仓储。
	Task *store.Store[authmodel.Task]
	// 套餐三件套。
	Plan       *store.Store[authmodel.Plan]
	PlanModule *store.Store[authmodel.PlanModule]
	PlanQuota  *store.Store[authmodel.PlanQuota]
	// 权限组与策略评估日志。
	PermGroup     *store.Store[authmodel.PermissionGroup]
	PolicyEvalLog *store.Store[authmodel.PolicyEvaluationLog]
	// 站内消息三表。
	Message         *store.Store[authmodel.InternalMessage]
	MessageCategory *store.Store[authmodel.InternalMessageCategory]
	Recipient       *store.Store[authmodel.InternalMessageRecipient]
}

// lastRepos 保存首次 InitBridges 建立的仓储聚合，供**幂等重入**返回同一实例。
//
// 为什么保留这一个包级引用：InitBridges 由 e2e
// 的 22 个 helper 与装配根反复调用，幂等 guard 命中时须返回「同一套仓储」——
// 每次新建 Repositories 会与首轮建立的 store（底层 gorm 连接）脱钩，调用方拿到
// 的句柄也不一致。故保留一个**只写一次**的引用：它不承载「请求期读取」语义，
// 只作幂等返回值缓存。
var lastRepos *Repositories

// LastRepositories 返回首次 InitBridges 建立的仓储聚合（未初始化时为 nil）。
//
// 供**走生产装配路径的测试**读取仓储：这类测试（如 cmd/bald-admin 的
// assembly_e2e_test）不直接调 InitBridges，拿不到返回值，只能经此访问器观察
// 「装配链是否真把仓储建起来了」。生产代码不应调用——业务依赖一律经域声明包的
// Wire 构造期注入（Deps getter，见 internal/apiserver/domains/*/domain.go）。
func LastRepositories() *Repositories { return lastRepos }

// bridgesMu 串行化 InitBridges 的 check-then-act（并发首调时
// 双 goroutine 同时通过 nil 判据、各自生成 RSA 密钥对、后写覆盖先写——
// 败者持有与胜者不同的 Signer 密钥，签发/验签闭环破坏）。用互斥而非
// sync.Once：Once.Do 失败也计数，与下方「失败路径重入重新生成密钥无害」
// 的语义冲突（失败须可重试）。
var bridgesMu sync.Mutex

// InitBridges 初始化认证/授权/存储桥接。
// 幂等：已完整初始化（DB 与 Authenticator 均非 nil）则直接返回，避免重复生成
// RSA 密钥对导致签发方与验签方密钥不一致（非对称下每次生成新密钥对，重复初始化
// 会破坏闭环）。判据必须是「装配完成」而非「步骤 1 已执行」：Authenticator 在
// openDB/seed 之前置位，若中途失败（如 DB 不可达）后重入，旧判据会直接返回 nil，
// 而 DB/stores 仍为 nil——下游 NPE；失败路径重入重新生成密钥对无害（彼时未对外
// 服务过任何 token）。
func InitBridges(ctx context.Context) (*Repositories, error) {
	bridgesMu.Lock()
	defer bridgesMu.Unlock()
	if DB != nil && Authenticator != nil {
		return lastRepos, nil
	}
	// 1) Authenticator（bald-authn-jwt，RSA 非对称）。
	// 演示用启动时生成 RSA-2048 密钥对：签发方持私钥、验证方只持公钥，实现签发/
	// 验签权解耦（核心收益：下游网关/微服务只需公钥即可验签，无需也不敢持有私钥）。
	// 生产应从 KMS / 固定 PEM 文件加载密钥（重启后旧 token 仍有效、私钥可进 HSM）。
	priv, err := authnjwt.GenerateRSA(2048)
	if err != nil {
		return nil, fmt.Errorf("bootstrap: generate RSA key: %w", err)
	}
	// v0.3.2 起 NewAuthenticator 构造期即校验密钥（fail-fast），返回 error。
	signer, err := authnjwt.NewAuthenticator(
		authnjwt.WithRSAKeys(priv, &priv.PublicKey),
		authnjwt.WithIssuer("bald-admin"),
		authnjwt.WithLeeway(0),
	)
	if err != nil {
		return nil, fmt.Errorf("bootstrap: build signer authenticator: %w", err)
	}
	Signer = signer
	verifier, err := authnjwt.NewAuthenticator(
		authnjwt.WithRSAKeys(nil, &priv.PublicKey), // 仅公钥：验签方无法伪造
		authnjwt.WithIssuer("bald-admin"),
		authnjwt.WithLeeway(0),
	)
	if err != nil {
		return nil, fmt.Errorf("bootstrap: build verifier authenticator: %w", err)
	}
	Authenticator = verifier

	// 2) Store（bald-store-gorm，DSN 由配置注入）。
	// DB/Redis/MinIO 优先消费注入实例（WireDatabase/WireCache/WireStorage，
	// Serve 装配的阶段 B 经段驱动 Provider 构造）；未注入才自建（既有测试与
	// 独立调用路径零改动）。默认 SQLite 内存库，生产经 env
	// BALD_ADMIN_DB_DSN 切换到外部 PostgreSQL/MySQL。
	db := DB
	if db == nil {
		var err error
		if db, err = openDB(depsBootstrap.GetDatabase().GetSql()); err != nil {
			return nil, err
		}
	}
	if err := db.AutoMigrate(&authmodel.User{}, &authmodel.Role{}, &authmodel.Secret{}, &authmodel.AuditRecord{}, &authmodel.Tenant{},
		&authmodel.Menu{}, &authmodel.Permission{}, &authmodel.RolePolicy{},
		&authmodel.DictType{}, &authmodel.DictEntry{}, &authmodel.File{},
		&authmodel.Language{},
		&authmodel.UserMFAFactor{}, &authmodel.UserCredential{}, &authmodel.LoginPolicy{},
		&authmodel.OrgUnit{}, &authmodel.Position{}, &authmodel.Task{},
		&authmodel.InternalMessage{}, &authmodel.InternalMessageCategory{},
		&authmodel.InternalMessageRecipient{},
		&authmodel.PermissionGroup{}, &authmodel.PolicyEvaluationLog{},
		&authmodel.Plan{}, &authmodel.PlanModule{}, &authmodel.PlanQuota{}); err != nil {
		return nil, err
	}
	DB = db

	// 注册 data_access 类审计的 gorm SQL 采集回调。
	// 采集机制是 gorm Callback（见 sqlaudit 包头注）。**必须在 AutoMigrate
	// 之后**——否则迁移期间的 DDL 也会被采集（噪音），且审计表尚未建好。
	// 防重入：sqlaudit 在落库审计时打 ctx sinking 标记 + 表名双保险。
	sqlaudit.Register(db)

	// 可选 Redis 后端：供缓存/审计流复用同一真实连接。不可达仅 warn（审计流降级），
	// 不阻断启动（与 SQLite 内存库同构的"真实但可选"简化）。
	// 注入态优先（WireCache 已注入则跳过自建），否则 resolveRedis
	// 解析（env BALD_ADMIN_REDIS_ADDR 优先，其次配置段 cache.redis）。
	// 构造走 BuildRedisCache（cache/redis 适配器 + 探活），连接记入 RedisClient。
	if RedisCache == nil {
		redisAddr, redisPassword, redisDB := resolveRedis()
		rc, rerr := BuildRedisCache(redisAddr, redisPassword, redisDB)
		if rerr != nil {
			log.Warn(ctx, "redis init skipped, audit stream disabled", "error", rerr.Error())
		} else {
			RedisCache = rc
		}
	}

	// （建议二）：仓储聚合为**显式返回值**，不再写入包级变量。
	repos := &Repositories{
		User:       store.NewStore[authmodel.User](baldgorm.NewGormProvider(db, func(u *authmodel.User) string { return u.ID })),
		Role:       store.NewStore[authmodel.Role](baldgorm.NewGormProvider(db, func(r *authmodel.Role) string { return r.ID }), store.WithPlatformLevel[authmodel.Role]()),
		Secret:     store.NewStore[authmodel.Secret](baldgorm.NewGormProvider(db, func(s *authmodel.Secret) string { return s.ID })),
		Tenant:     store.NewStore[authmodel.Tenant](baldgorm.NewGormProvider(db, func(t *authmodel.Tenant) string { return t.ID }), store.WithPlatformLevel[authmodel.Tenant]()),
		Menu:       store.NewStore[authmodel.Menu](baldgorm.NewGormProvider(db, func(m *authmodel.Menu) string { return m.ID }), store.WithPlatformLevel[authmodel.Menu]()),
		Permission: store.NewStore[authmodel.Permission](baldgorm.NewGormProvider(db, func(p *authmodel.Permission) string { return p.ID }), store.WithPlatformLevel[authmodel.Permission]()),
		RolePolicy: store.NewStore[authmodel.RolePolicy](baldgorm.NewGormProvider(db,
			func(p *authmodel.RolePolicy) string { return p.ID }), store.WithPlatformLevel[authmodel.RolePolicy]()),
		DictType:  store.NewStore[authmodel.DictType](baldgorm.NewGormProvider(db, func(t *authmodel.DictType) string { return t.ID })),
		DictEntry: store.NewStore[authmodel.DictEntry](baldgorm.NewGormProvider(db, func(e *authmodel.DictEntry) string { return e.ID })),
		Language:  store.NewStore[authmodel.Language](baldgorm.NewGormProvider(db, func(l *authmodel.Language) string { return l.ID }), store.WithPlatformLevel[authmodel.Language]()),
		File:      store.NewStore[authmodel.File](baldgorm.NewGormProvider(db, func(f *authmodel.File) string { return f.ID })),
		// 审计查询仓储（自增主键）。分页走
		// ListWithPaging，页大小经 WithPageSize/WithMaxPageSize 配置——
		// 保持原 auditlog 业务常量 50/200（审计记录量大，防大结果集拖垮查询；
		// 框架默认 10/100 会让每页从 50 掉到 10，是行为回退）。
		// 注意：租户隔离由 translate→mergeTenant 自动注入（本域原为跨租户全量，
		// 现为仅本租户可见，见 biz/v1/auditlog 包注释）。
		Audit: store.NewStore[authmodel.AuditRecord](baldgorm.NewGormProvider(db, func(r *authmodel.AuditRecord) string {
			return strconv.FormatUint(uint64(r.ID), 10)
		}), store.WithPageSize[authmodel.AuditRecord](50), store.WithMaxPageSize[authmodel.AuditRecord](200)),
		// MFA 因子仓储（业务键主键，同 RolePolicy 范式）。
		MFAFactor: store.NewStore[authmodel.UserMFAFactor](baldgorm.NewGormProvider(db,
			func(f *authmodel.UserMFAFactor) string { return f.ID })),
		// 凭证 + 登录策略仓储（业务键主键）。
		Credential: store.NewStore[authmodel.UserCredential](baldgorm.NewGormProvider(db,
			func(c *authmodel.UserCredential) string { return c.ID })),
		LoginPolicy: store.NewStore[authmodel.LoginPolicy](baldgorm.NewGormProvider(db,
			func(p *authmodel.LoginPolicy) string { return p.ID })),
		// 组织单元（树）+ 职位仓储。
		OrgUnit: store.NewStore[authmodel.OrgUnit](baldgorm.NewGormProvider(db,
			func(o *authmodel.OrgUnit) string { return o.ID })),
		Position: store.NewStore[authmodel.Position](baldgorm.NewGormProvider(db,
			func(p *authmodel.Position) string { return p.ID })),
		// 任务定义仓储。
		Task: store.NewStore[authmodel.Task](baldgorm.NewGormProvider(db,
			func(t *authmodel.Task) string { return t.ID })),
		// 站内消息三表。
		Message: store.NewStore[authmodel.InternalMessage](baldgorm.NewGormProvider(db,
			func(m *authmodel.InternalMessage) string { return m.ID })),
		MessageCategory: store.NewStore[authmodel.InternalMessageCategory](baldgorm.NewGormProvider(db,
			func(c *authmodel.InternalMessageCategory) string { return c.ID })),
		Recipient: store.NewStore[authmodel.InternalMessageRecipient](baldgorm.NewGormProvider(db,
			func(r *authmodel.InternalMessageRecipient) string { return r.ID })),
		// 权限组 + 策略评估日志。
		PermGroup: store.NewStore[authmodel.PermissionGroup](baldgorm.NewGormProvider(db,
			func(g *authmodel.PermissionGroup) string { return g.ID })),
		PolicyEvalLog: store.NewStore[authmodel.PolicyEvaluationLog](baldgorm.NewGormProvider(db,
			func(l *authmodel.PolicyEvaluationLog) string { return l.ID })),
		// 套餐三件套。
		Plan: store.NewStore[authmodel.Plan](baldgorm.NewGormProvider(db,
			func(p *authmodel.Plan) string { return p.ID })),
		PlanModule: store.NewStore[authmodel.PlanModule](baldgorm.NewGormProvider(db,
			func(m *authmodel.PlanModule) string { return m.ID })),
		PlanQuota: store.NewStore[authmodel.PlanQuota](baldgorm.NewGormProvider(db,
			func(q *authmodel.PlanQuota) string { return q.ID })),
	}
	lastRepos = repos
	if err := seed(ctx, repos); err != nil {
		return nil, err
	}

	// 2.5) 多租户隔离：注册 tenant_id 维度，Store 查询自动注入等值过滤，
	// 业务 handler 无需手写，避免跨租户数据泄漏。DefaultTenantFunc 读取 authn
	// 认证后注入 contextx 的 TenantID。
	store.RegisterTenant("tenant_id", store.DefaultTenantFunc)

	// 3) Authorizer：由 casbin 桥接 authz.Authorizer 实现（其实现晋升 contrib
	//    bald-authz-casbin，内嵌通用 RBAC 模型）。策略数据化装载：p 行读
	//    RolePolicy 表、g 行读 User.Roles——静态 rbac_policy.csv 已删除，策略单一真源
	//    收敛到 DB（改库重启即生效；无策略行时 casbin 默认拒绝，fail-closed）。
	// 系统级装载（同 buildAuthorizer）：注册租户维度之后的全量读，
	// 显式平台豁免（v0.16.0 store fail-closed）。
	policyCSV, err := loadPolicyCSV(contextx.WithPlatform(ctx), repos)
	if err != nil {
		return nil, err
	}
	az, err := casbinauthz.New(policyCSV)
	if err != nil {
		return nil, err
	}
	// 用可热重载装饰器包装——运行期新增用户/改角色后，
	// 业务调用 ReloadPolicies() 即可让新权限生效（否则须重启进程）。
	// 重建函数复用 buildAuthorizer（与首次构造同一逻辑，语义一致）。
	// 闭包捕获本次的 repos——重载读同一套仓储（已核实该闭包在运行期触发）。
	reloadable := appauthz.NewReloadable(az, func() (authz.Authorizer, error) {
		return buildAuthorizer(context.Background(), repos)
	})
	// 再包一层 object 别名装饰器（bald 的 contrib/authz-casbin 实现）：传输中立
	// 归一化把 gRPC Service 名压成无分隔小写（OrgUnitService→"orgunit"），而策略
	// object 沿用 HTTP 路径段命名（"org-units"）；casbin 精确匹配下 gRPC 面恒 403。
	// 装饰器在内层**明确拒绝**后按等价名重试，不放宽任何语义边界；它同时转发
	// Reload，故包在可重载装饰器外不改变热重载行为。
	alias := authzcasbin.NewAlias(reloadable, grpcObjectAliases)
	// 最外层再包一层判定记录装饰器：每次授权判定（allow 与 deny 都记）落一条
	// 策略评估日志，GET /v1/policy-evaluation-logs 从此有真实数据。
	// 写入面经闭包在**请求期**读包级钩子（装配期 permgroup 域尚未 Wire，且
	// bootstrap 不能直接 import 它——见 SetEvalRecorder 注），未注入即纯透传。
	// 装在最外层还有一层含义：别名重试发生在内层，一次请求只产生一条日志。
	Authorizer = appauthz.NewRecording(alias, func() appauthz.EvaluationRecorder {
		if evalRecorder == nil {
			return nil
		}
		return evalRecorder()
	})
	// 热重载仍指向内层：别名层无状态，重建策略快照即可。
	setPolicyReloader(reloadable.Reload)

	log.Info(ctx, "bridges initialized",
		"authenticator", "bald-authn-jwt", "authorizer", "casbin", "store", "bald-store-gorm")
	return repos, nil
}

// seed 写入 MVP 初始用户与角色（生产应走迁移脚本/初始化任务）。
func seed(ctx context.Context, repos *Repositories) error {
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
func seedPolicies(ctx context.Context, repos *Repositories) error {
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

// 注册外部 SQL 后端的 gorm dialector（注册制：未 import 的后端不进依赖树，
// 与 registry 各后端契约装配同模式；sqlite 由 contrib/store-gorm 预注册为缺省引擎，
// 纯 Go driver 零 CGO——本机/CI 无 gcc 环境可跑）。
func init() {
	baldgorm.RegisterDialector("postgres", postgres.Open)
	baldgorm.RegisterDialector("postgresql", postgres.Open)
	baldgorm.RegisterDialector("mysql", mysql.Open)
}

// openDB 打开应用主库（装配逻辑上提 contrib/store-gorm 的 Open，本函数只保留
// 应用特有的来源约定）：
//   - DSN 优先级：env BALD_ADMIN_DB_DSN > 契约段 database.sql > SQLite 内存库
//     （零外部依赖，便于快速开发与 e2e）；
//   - 驱动优先级：契约段 driver 字段 > DSN scheme 推断；未注册驱动 fail-fast；
//   - 契约段连接池参数（max_idle/max_open/lifetime）一并消费。
//
// sqlCfg 由调用方传入（DatabaseProvider 直收契约段，或 InitBridges 传
// depsBootstrap 的段），nil = 无契约段（env/内存库路径）。
//
// 注意：本函数返回的连接用于 AutoMigrate + seed；多连接场景 SQLite 内存库须用
// cache=shared 且 keep 一个引用，否则其他连接读到空库。
func openDB(sqlCfg *bootstrapv1.Database_SQL) (*gorm.DB, error) {
	opts := []baldgorm.Option{baldgorm.WithEnv("BALD_ADMIN_DB_DSN")}
	if sqlCfg != nil && sqlCfg.GetSource() != "" {
		opts = append(opts, baldgorm.WithConfig(sqlCfg))
	}
	db, err := baldgorm.Open(opts...)
	if err != nil {
		return nil, err
	}
	// SQLite 内存库（缺省 DSN，env/配置均未指定）：必须单连接。
	// 共享缓存内存库（file::memory:?cache=shared）在**最后一个连接关闭时
	// 销毁**——database/sql 的空闲连接回收在多次开停之间可能把池清空，
	// 复用的 gorm 句柄随后在全新空库上执行查询，产生偶发
	// "no such table"。单连接彻底消除该竞态（测试/缺省场景串行查询，
	// 无吞吐代价）；生产一律显式 DSN（PostgreSQL/MySQL），不受影响。
	if sqlCfg == nil || sqlCfg.GetSource() == "" {
		if os.Getenv("BALD_ADMIN_DB_DSN") == "" {
			if sqlDB, derr := db.DB(); derr == nil {
				sqlDB.SetMaxOpenConns(1)
				sqlDB.SetMaxIdleConns(1)
			}
		}
	}
	return db, nil
}

// resolveRedis 解析 Redis 连接参数：env BALD_ADMIN_REDIS_ADDR 优先（覆盖手段），
// 其次配置段 cache.redis（addr/password/db）；两者皆空返回空 addr（禁用态，
// BuildRedisCache 返回 nil，调用方降级直连）。
// 返回三元组而非 []rediscache.Option——cache/redis 适配器只收已构造的
// client，连接参数在 BuildRedisCache 内落到 goredis.Options。
func resolveRedis() (addr, password string, db int) {
	if a := os.Getenv("BALD_ADMIN_REDIS_ADDR"); a != "" {
		return a, "", 0
	}
	rc := depsBootstrap.GetCache().GetRedis()
	if rc == nil || rc.GetAddr() == "" {
		return "", "", 0
	}
	return rc.GetAddr(), rc.GetPassword(), int(rc.GetDb())
}

// ResolveRedisAddr 返回生效的 Redis 地址（空串 = 未配置，消费方降级）。
//
// 供**运行期**消费者（asynq 服务器构造）使用——与 resolveRedis 同源同优先级
// （env BALD_ADMIN_REDIS_ADDR > 契约段 cache.redis），避免两条链各读一处。
//
// 时序约束：须在 Configure（注入契约段）之后调用。构造期调用会因
// depsBootstrap 尚未注入而只看到 env 通道——这正是 asynq 构造期读取
// cache.redis 不生效的根因（见 cmd/bald-admin/app/asynq.go 注释）。
func ResolveRedisAddr() string {
	addr, _, _ := resolveRedis()
	return addr
}

// dsnScheme 的解析逻辑已上提 contrib/store-gorm（Open 的 scheme 推断）。

// loadPolicyCSV 从 DB 装载 casbin 策略（策略数据化）：
//   - p 行：RolePolicy 表全量（role,object,action 三元组）；
//   - g 行：UserStore 全量用户的 Roles 字段展开（subject→角色绑定）。
//
// 返回 csv 文本注入 contrib casbin。空库 → 空 csv → casbin 默认拒绝（fail-closed），
// 即「无策略时全部请求 403」——授权不因缺数据而放开。
func loadPolicyCSV(ctx context.Context, repos *Repositories) (string, error) {
	policies, _, err := repos.RolePolicy.List(ctx, &store.Where{})
	if err != nil {
		return "", fmt.Errorf("bootstrap: load role policies: %w", err)
	}
	users, _, err := repos.User.List(ctx, &store.Where{})
	if err != nil {
		return "", fmt.Errorf("bootstrap: load users for policy: %w", err)
	}
	var sb strings.Builder
	for _, p := range policies {
		fmt.Fprintf(&sb, "p, %s, %s, %s\n", p.Role, p.Object, p.Action)
	}
	for _, u := range users {
		for _, r := range u.RolesList() {
			fmt.Fprintf(&sb, "g, %s, %s\n", u.ID, r)
		}
	}
	return sb.String(), nil
}

// loadRBACMaps 已从 bootstrap 移除：RBAC 策略改由 casbin 桥接加载；
// 策略进一步数据化——p 行 RolePolicy 表、g 行 User.Roles（见 loadPolicyCSV）。
