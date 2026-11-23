package gin

// admin_portal.go 管理面聚合 REST service 实现（接口由 gen domain 从
// admin_portal.proto 派生，见 admin_portal.bind.gen.go）。路径前缀 /admin/v1/*。
//
// 本域 authz 用**固定 object** 解析器（admin_portal）：不用 DefaultHTTPObject
// （路径首段会把 /admin/v1/routes 归一成 "admin"，与 /admin/components 管理
// 面组件目录撞名——给 viewer 开 "admin" 只读会连带放开组件目录，实测回归
// TestAdmin_Forbidden 由 403 变 200）。故挂载组由 portald 用固定解析器自建，
// 不走 AuthedGroup 默认解析器。
//
// 当前用户 uid 从 ctx claims 取（portalbiz.CurrentUserID），与迁移前一致。

import (
	"context"

	adminv1 "github.com/kalandramo/bald-admin/api/gen/go/admin/v1"
	portalbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/portal"
)

// portalService 实现 AdminPortalService REST 接口。
type portalService struct {
	biz *portalbiz.Biz
}

// NewPortalService 构造 portal 域 REST service 实现。
func NewPortalService(biz *portalbiz.Biz) *portalService {
	return &portalService{biz: biz}
}

func (s *portalService) GetNavigation(ctx context.Context, _ *adminv1.GetNavigationRequest) (*adminv1.ListRouteResponse, error) {
	uid, err := portalbiz.CurrentUserID(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items, err := s.biz.GetNavigation(ctx, uid)
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &adminv1.ListRouteResponse{Items: toRouteItemsPB(items)}, nil
}

func (s *portalService) GetMyPermissionCode(ctx context.Context, _ *adminv1.GetMyPermissionCodeRequest) (*adminv1.ListPermissionCodeResponse, error) {
	uid, err := portalbiz.CurrentUserID(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	codes, err := s.biz.GetMyPermissionCode(ctx, uid)
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &adminv1.ListPermissionCodeResponse{Codes: codes}, nil
}

func (s *portalService) GetInitialContext(ctx context.Context, _ *adminv1.GetInitialContextRequest) (*adminv1.InitialContextResponse, error) {
	uid, err := portalbiz.CurrentUserID(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	routes, codes, err := s.biz.GetInitialContext(ctx, uid)
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &adminv1.InitialContextResponse{
		Menus:       toRouteItemsPB(routes),
		Permissions: codes,
	}, nil
}

// toRouteItemsPB 递归转换路由项。
func toRouteItemsPB(items []*portalbiz.RouteItem) []*adminv1.MenuRouteItem {
	if len(items) == 0 {
		return nil
	}
	out := make([]*adminv1.MenuRouteItem, 0, len(items))
	for _, it := range items {
		out = append(out, &adminv1.MenuRouteItem{
			Path:      it.Path,
			Name:      it.Name,
			Component: it.Component,
			Redirect:  it.Redirect,
			Title:     it.Title,
			Icon:      it.Icon,
			Order:     it.Order,
			Children:  toRouteItemsPB(it.Children),
		})
	}
	return out
}
