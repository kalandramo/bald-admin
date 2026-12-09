package domains

import (
	"context"
	"fmt"
	"net/http"

	"github.com/kalandramo/bald/pkg/appkit/api"
)

// StandardDomain 收敛「biz 节点 + routes 节点」这一通用域拓扑：20 个域在
// 迁移期同形（构造 biz、委托 hgin 注册路由），逐域手写 Declare 与执行 switch
// 只是复制粘贴，拓扑本身没有差异。
//
//   - build 在 domain.<name>.biz（wire 相）执行——构造领域能力；
//   - mount 在 domain.<name>.routes（serve 相，依赖 biz 节点）执行——仅当声明了
//     HTTP 面（WithHTTP 的业务 handler）时投影该节点。
//
// Services 不在本函数内：gRPC 注册是 server 构建时的延迟回调（grpc.Server 在
// 域窗口里不存在），调用方在自己的 Domain.Services 上挂接。
//
// pkg 只作错误文案前缀（与各域既有的「未就绪/断言」错误同款，定位到域包）。
func StandardDomain(name, pkg string, build func(context.Context, api.Runtime) error, mount func(http.Handler) error) api.Domain {
	bizKey := api.ResourceKey("domain." + name + ".biz")
	routesKey := api.ResourceKey("domain." + name + ".routes")
	return api.Domain{
		Name: name,
		Declare: func(_ context.Context, s api.PlanScope) ([]api.Node, error) {
			nodes := []api.Node{{Key: bizKey, Phase: api.PhaseWire, Priority: 10}}
			if mount == nil || s.Decl.HTTPHandler == nil {
				return nodes, nil
			}
			return append(nodes, api.Node{
				Key:       routesKey,
				Segments:  []string{"server.http"},
				Phase:     api.PhaseServe,
				Priority:  10,
				DependsOn: []api.ResourceKey{bizKey},
			}), nil
		},
		ApplyNode: func(ctx context.Context, rt api.Runtime, node api.Node) error {
			if node.Key == bizKey {
				return build(ctx, rt)
			}
			if node.Key == routesKey && mount != nil {
				h := rt.HTTPHandler()
				if h == nil {
					return fmt.Errorf("%s: declared node %q has no HTTP face at execution time", pkg, node.Key)
				}
				return mount(h)
			}
			return fmt.Errorf("%s: unknown declared node %q", pkg, node.Key)
		},
	}
}
