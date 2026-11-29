package gin

// user.go 用户管理 REST service 实现（接口由 gen domain 从 user.proto 派生，
// 见 user.bind.gen.go）。租户内读写：跨租户访问由 store 层自动拦为 404；
// 授权经归一化权限点（user + get/post/put/delete），admin 全权、viewer 只读。

import (
	"context"

	userv1 "github.com/kalandramo/bald-admin/api/gen/go/user/v1"
	userbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/user"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// userService 实现 UserService REST 接口。
type userService struct {
	biz *userbiz.Biz
}

// NewUserService 构造 user 域 REST service 实现。
func NewUserService(biz *userbiz.Biz) *userService {
	return &userService{biz: biz}
}

func (s *userService) ListUsers(ctx context.Context, _ *userv1.ListUsersRequest) (*userv1.ListUsersResponse, error) {
	users, err := s.biz.List(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*userv1.User, 0, len(users))
	for _, u := range users {
		items = append(items, convert.UserToPB(u))
	}
	return &userv1.ListUsersResponse{Users: items, Total: uint32(len(items))}, nil
}

func (s *userService) GetUser(ctx context.Context, req *userv1.GetUserRequest) (*userv1.GetUserResponse, error) {
	u, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &userv1.GetUserResponse{User: convert.UserToPB(u)}, nil
}

func (s *userService) CreateUser(ctx context.Context, req *userv1.CreateUserRequest) (*userv1.CreateUserResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	u, err := s.biz.Create(ctx, req.GetId(), req.GetUsername(), req.GetRoles(), req.GetPassword())
	if err != nil {
		return nil, mapBizErr(err) // ID 冲突→409、内部→500
	}
	return &userv1.CreateUserResponse{User: convert.UserToPB(u)}, nil
}

func (s *userService) UpdateUser(ctx context.Context, req *userv1.UpdateUserRequest) (*userv1.UpdateUserResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	u, err := s.biz.Update(ctx, req.GetId(), req.GetUsername(), req.GetRoles(), req.GetPassword())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &userv1.UpdateUserResponse{User: convert.UserToPB(u)}, nil
}

func (s *userService) DeleteUser(ctx context.Context, req *userv1.DeleteUserRequest) (*userv1.DeleteUserResponse, error) {
	ok, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("user/not_found", "user not found")
	}
	return &userv1.DeleteUserResponse{Deleted: req.GetId()}, nil
}
