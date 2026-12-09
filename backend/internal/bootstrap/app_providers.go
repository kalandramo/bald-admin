package bootstrap

// providers.go —— **业务自持语义**的段驱动 Provider 集合（各段由 Provider
// 声明，经 appkit.MustServe 的段驱动装配引擎消费；范本 contrib/store-gorm 的
// AppProvider 与 _example/bald/main.go）。
//
// 通用后端已全部由官方 Provider 承担，在 assembly.go 的 options 清单里并列
// 声明：database.sql→store-gorm、storage.minio/s3、registry.nacos、
// config→config-nacos、tracer/metrics→observability-otlp、logger→std。
//
// 本文件只放官方 Provider 覆盖不了的业务语义：
//   - cache.redis：Redis 不可达仅告警（审计流降级），且把底层原生 client
//     记入 RedisClient 供 TokenStore/验证码/MFA/审计流/cachemonitor 复用；
//   - app：把 ApplyScope.App 绑定给业务侧句柄。audit 段见 audit_wiring.go。
//
// 两者的节点元数据（Key/相位/优先级/热更/停机效果）由 appkit/segment 段族表
// 派生，本文件只写 Build 主体与例外位（S4：四件套接缝收敛）。
//
// App 绑定：Serve 路径下 App 由框架内部构造，业务声明期拿不到实例——阶段 B
// Provider 的 ApplyScope.App 是业务侧唯一取用点（本仓的管理面 handler 经
// appRef 请求期取 App、BeforeStart 经 appRef 读 Settings，都依赖此绑定）。
// 绑定由 appBindingProvider 承担：契约 app 段被 bconf.NewBootstrap 预填（恒
// 存在），且 app 顶层段缺省相位即阶段 B——故它**无条件**触发，不依赖任何
// 业务段是否配置。

import (
	"context"
	"fmt"

	"github.com/kalandramo/bald/cache"
	"github.com/kalandramo/bald/log"
	"github.com/kalandramo/bald/pkg/appkit"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/appkit/segment"
)

// configNamespace 是本进程的配置命名空间常量——决定 `--config` 缺省路径
// `configs/{configNamespace}.yaml`（经 api.ConfigFile 声明，Serve 内部的
// parseConfigFlag 以它为默认值）。
//
// env 前缀（`BALD_ADMIN_*`）与多环境文件名由**契约 app.name 派生**
// （两遍合并：文件层先解析 app.name，再按它挂 env 层）——configs/bald-admin.yaml
// 的 app.name: bald-admin 即其来源，契约无 app.name 时启动 fail-fast 且报错
// 可行动。
const configNamespace = "bald-admin"

// configFileDefault 本地配置文件缺省路径，由 configNamespace 派生而非独立字面量。
//
// 必须显式声明路径（不能传空串让框架自动发现）——两者行为不同：
//   - 显式路径：文件缺失 → fail-fast（`open ...: cannot find the path`），
//     启动即暴露，且报错直指缺失文件；
//   - 空串：框架 discoverLocalFile 找不到文件时静默跳过文件层，最终以
//     `no config source configured` 报错——真实原因（文件不在）被掩盖。
//
// 本服务的配置携带 DB/Redis 凭据，宁可启动即失败也不要半配置运行。
const configFileDefault = "configs/" + configNamespace + ".yaml"

// ---------------------------------------------------------------------------
// cache 段：业务桥接（env 优先级 / 降级 / RedisClient 记录）
// ---------------------------------------------------------------------------

// cacheRedisProvider 构造 cache.redis 段的业务 Provider，保留桥接语义：
//   - 官方 cache/redis contract.AppProvider 在段存在时 validate/dial/Ping
//     **fail-fast**；本服务要求 Redis 不可达仅降级（审计流禁用），且
//     BuildRedisCache 需把底层原生 client 记入 RedisClient 供
//     TokenStore/验证码/MFA/审计流/cachemonitor 复用——官方 Provider 自行
//     持有连接，无法在同一次构造里完成记录（取舍：保留业务 Provider，
//     接缝与 audit 段同款「用户声明自己的 Provider」）；
//   - Redis 不可达仅 warn 不阻断（审计流降级），与 InitBridges 既有语义一致
//     ——返回空产物，消费侧按缺失降级；
//   - BuildRedisCache 经 UseRedisClient 把底层 client 记入 RedisClient
//     （审计流等消费方复用）；连接生命周期归本进程（适配器 Close 不关
//     client，无 cleanup）。
//
// 节点形状取自段族表 cache 族（阶段 B / PriorityCache / ReloadRestart /
// 停机效果 appkit:cache-clients 沿用旧 canonical 名；客户端地址变更需重启：
// 连接池/底层 client 不原地重建）；Kind 是声明者身份位，显式给。
func cacheRedisProvider() api.Provider {
	return segment.New("cache.redis", func(ctx context.Context, s api.ApplyScope, _ api.Node) (api.Products, api.Cleanup, error) {
		rc := s.Config.GetCache().GetRedis()
		if rc == nil || rc.GetAddr() == "" {
			return api.Products{}, nil, nil // 段存在但空 addr：禁用态（与 resolveRedis 空返回同构）
		}
		c, err := BuildRedisCache(rc.GetAddr(), rc.GetPassword(), int(rc.GetDb()))
		if err != nil {
			log.Warn(ctx, "redis init skipped, audit stream disabled", "error", err.Error())
			return api.Products{}, nil, nil
		}
		// 产物键与消费侧句柄同源（v2 词汇：写侧字符串消失）——CacheRedis 即
		// api.NewKey[cache.Cache]("cache.redis")，两处同键才能在装配期对账。
		return api.NewProducts(api.Put(api.NewKey[cache.Cache]("cache.redis"), c)), nil, nil
	}, segment.Kind("cache"))
}

// CacheRedis 是本业务 cache.redis Provider 的类型化句柄。产物是 cache.Cache
// 适配器（与官方 contract 的 *rediscache.Cache 不同型——本业务消费方还依赖
// BuildRedisCache 记录的 RedisClient，见上方取舍说明）。
var CacheRedis = api.NewKey[cache.Cache]("cache.redis")

// ---------------------------------------------------------------------------
// app 段：App 实例绑定（无条件触发的阶段 B Provider）
// ---------------------------------------------------------------------------

// appBindingProvider 构造 App 绑定 Provider（把 ApplyScope.App 绑定给业务侧
// 句柄 appRef）。契约 app 段被 bconf.NewBootstrap 预填、恒存在，app 顶层段
// 缺省相位即阶段 B（appkit.phaseByTop）——故本 Provider 在每次 Serve 装配中
// **无条件**触发，App 绑定不依赖任何业务段是否配置。无产物、无清理（纯副作用
// 绑定）；bindApp 为 nil 在 Build 时显式失败（装配缺陷）。
//
// 节点形状取自段族表 app 族（阶段 B、优先级 0——绑定排在任何资源 Provider
// 之前，后续 Provider/BeforeStart 都拿得到 App）；两处例外显式给：Key 用
// "app.binding" 避开框架合成的 app 元数据节点（同 Key 即冲突），
// Kind 是声明者身份位。
func appBindingProvider(bindApp func(*appkit.App)) api.Provider {
	return segment.New("app", func(_ context.Context, s api.ApplyScope, _ api.Node) (api.Products, api.Cleanup, error) {
		if bindApp == nil {
			return api.Products{}, nil, fmt.Errorf("appBindingProvider: bindApp not wired (assembly bug)")
		}
		// 显式类型断言：声明侧收窄到 api.Runtime（编排面刻意不可达），而本业务
		// 绑定句柄要交回 *appkit.App 供管理面 ListComponents 等编排调用——这是
		// 业务侧自留的逃逸用法，必须显式表态并承认识别风险；引擎实现一旦换型
		// 在装配期即报错，不静默。
		app, ok := s.App.(*appkit.App)
		if !ok {
			return api.Products{}, nil, fmt.Errorf("appBindingProvider: ApplyScope.App is %T, want *appkit.App (engine implementation changed?)", s.App)
		}
		bindApp(app)
		return api.Products{}, nil, nil
	}, segment.Key("app.binding"), segment.Kind("app"))
}
