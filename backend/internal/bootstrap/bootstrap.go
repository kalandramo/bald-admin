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
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"

	bootstrapv1 "github.com/kalandramo/bald/bconf/gen/go/bootstrap/v1"
	"github.com/kalandramo/bald/cache"
	s3oss "github.com/kalandramo/bald/oss/s3"

	"github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/file/filestore"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	"github.com/kalandramo/bald-admin/internal/bootstrap/repo"
	"github.com/kalandramo/bald-admin/internal/bootstrap/seeddata"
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

// Repositories 是本应用仓储聚合的类型别名（S4 拆分：定义与构造见
// internal/bootstrap/repo；别名保持 bootstrap.Repositories 的全部既有用法）。
type Repositories = repo.Repositories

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

	// （建议二）：仓储聚合为**显式返回值**，不再写入包级变量；
	// 定义与构造 S4 拆至 internal/bootstrap/repo（行为不变）。
	repos := repo.New(db)
	lastRepos = repos
	if err := seeddata.Bootstrap(ctx, repos); err != nil {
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
