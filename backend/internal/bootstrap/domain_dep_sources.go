package bootstrap

import (
	"time"

	goredis "github.com/redis/go-redis/v9"

	filestore "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/file/filestore"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
	"github.com/kalandramo/bald-admin/internal/security/captcha"
	"github.com/kalandramo/bald-admin/internal/security/mfa"
	"github.com/kalandramo/bald-admin/internal/security/token"
	"github.com/kalandramo/bald/cache"
	authnjwt "github.com/kalandramo/bald/contrib/authn-jwt"
	s3oss "github.com/kalandramo/bald/oss/s3"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/pkg/authz"
)

// DomainDepSources 是域依赖的唯一取值入口：**字段集固定，不随域增长**。
//
// 生成物 internal/bootstrap/domains.gen.go 的 setupDeclaredDomainDeps 按
// appspec.json domains[].deps 逐域拼装 <域>.Setup(<域>.Deps{...})，其中每个
// 依赖的表达式形如
//
//	func() *store.Store[authmodel.Tenant] { return src.Store().Tenant }
//
// 生成器只做文本搬运（expr 原样进产物），类型与 getter 命名留在应用声明面；
// src 就是这个结构体的零值可读形态。新增业务域时只改 appspec.json 的
// domains[].deps 并重新生成，本文件与 assembly.go 的装配段都不用动——这正是
// 「新增域装配改动 0」这条判据的落点。
//
// 全部字段都是**迟到取值函数**而非实例：域依赖的真实实例由 BeforeStart 内
// 的 InitBridges / WireStorage 等构造（域 Wire 晚于 BeforeStart 执行），
// 装配期先登记 getter，届时读到已就绪实例。闭包内赋值必须用 `=`（`:=` 会
// 新建同名局部变量，外层仍是 nil——getter 读不到）。
//
// 装配层必须**全部填满**：某个域声明了某依赖而这里给了 nil，会在该域 Wire
// 取依赖时 nil 解引用——这是接线缺失，应当当场炸而不是降级运行。
type DomainDepSources struct {
	// Store 返回仓储集合（*Repositories，字段即各 model 的 GORM store）。
	Store func() *Repositories
	// Authn 返回认证器（token 校验）；Authz 返回授权器（策略判定）。
	Authn func() authn.Authenticator
	Authz func() authz.Authorizer
	// Cache 返回业务缓存（配置驱动 RedisCache 优先、env 兼容通道兜底）。
	Cache func() cache.Cache
	// ObjectStorage 是文件模块实际消费的对象存储抽象（本地/S3 双面桥接面）。
	ObjectStorage func() filestore.ObjectStorage
	// S3Storage 是可选 S3 兼容对象存储后端（storage.s3 段构造，未配置时 nil）。
	S3Storage func() *s3oss.Storage
	// Bucket 返回文件域使用的存储桶名（字节串直接落配置，不解析）。
	Bucket func() string
	// RedisClient 返回裸 Redis 客户端（缓存监控域要执行任意运维命令）。
	RedisClient func() goredis.UniversalClient
	// MFAChallenges 返回 MFA 挑战存储（无 Redis 时保持 nil = 禁用态）。
	MFAChallenges func() mfa.ChallengeStore

	// ---- auth 域独有（登录链路的装配层抉择产物）----
	// Signer 返回令牌签发器（bald-authn-jwt RSA 实例）。
	Signer func() authnjwt.Signer
	// ReloadPolicies 返回 casbin 策略热重载回调（登录成功后触发）。
	ReloadPolicies func() func() error
	// TokenStore 返回令牌服务端状态存储（nil = 无 Redis，禁用吊销）。
	TokenStore func() token.Store
	// CaptchaStore 返回验证码存储（nil = 不可用，登录 fail-closed）。
	CaptchaStore func() captcha.Store
	// PlatformResolver 返回平台级身份判据（纯函数）。
	PlatformResolver func() func(*authmodel.User) bool
	// TokenTTL 返回令牌有效期（access, refresh）；零值 = 沿用默认 TTL。
	TokenTTL func() (time.Duration, time.Duration)
}
