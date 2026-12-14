package org

// org_path_test.go 钉住组织单元对外字段的形状：**path 只由 code 组成**。
//
// 反例是 2026-12-14 联调实测到的：创建 acme → eng 之后，GET /v1/org-units 回的是
// `path: "/t-default:acme/t-default:eng"`，而同一个响应里的 parent_id 是干净的
// `"acme"`。原因在创建路径把**内部主键**（`<tenant>:<code>`）拼进了 path：
//
//	m.Path = path + "/" + m.ID
//
// path 表达的是组织层级，对外应当是 `/acme/eng`。租户前缀属于存储实现，泄漏到
// 对外字段既不必要也让前端无法用于展示或导航（它无从知道 `t-default:` 是什么）。
//
// 为什么值得一条判据：「零消费者」是它长期没被发现的原因（本字段只被存储与回读），
// 而不是它无害——一旦有人按契约用 path 做面包屑，就会把内部主键显示给终端用户。

import (
	"context"
	"strings"
	"testing"

	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/store"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

const testTenant = "t-default"

// newTestBiz 构造一个只带 orgUnit 仓储的 Biz（sqlite 内存库，无需外部服务）。
func newTestBiz(t *testing.T) *Biz {
	t.Helper()
	// 用生产同一条打开路径（store-gorm 预注册 sqlite 引擎），不额外引 gorm 驱动依赖。
	// 每条用例独立内存库名：共享 cache 的内存库在最后一个连接关闭时销毁，而连接池
	// 回收会让后续查询落到一个全新的空库上（本仓 openDB 注释记过这个坑）。
	dsn := "file:" + strings.ReplaceAll(t.Name(), "/", "_") + "?mode=memory&cache=shared&_fk=1"
	db, err := baldgorm.Open(baldgorm.WithDSN(dsn))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&authmodel.OrgUnit{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("db handle: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	ous := store.NewStore[authmodel.OrgUnit](baldgorm.NewGormProvider(db,
		func(o *authmodel.OrgUnit) string { return o.ID }))
	return New(ous, nil, nil)
}

// TestCreateOrgUnit_PathUsesCodes 断言三级树的 path 逐级为 `/code/code/code`，
// 且**不含租户前缀**（那正是 bug 的形态）。
func TestCreateOrgUnit_PathUsesCodes(t *testing.T) {
	b := newTestBiz(t)
	ctx := context.Background()

	mk := func(code, name, typ, parent string) *OrgUnit {
		t.Helper()
		u, err := b.CreateOrgUnit(ctx, testTenant, OrgUnit{
			Code: code, Name: name, Type: typ, ParentID: parent,
		})
		if err != nil {
			t.Fatalf("create %s: %v", code, err)
		}
		return u
	}

	acme := mk("acme", "Acme", "TYPE_COMPANY", "")
	eng := mk("eng", "研发中心", "TYPE_DIVISION", "acme")
	plat := mk("platform", "平台部", "TYPE_DEPARTMENT", "eng")

	want := map[string]string{
		"acme":     "/acme",
		"eng":      "/acme/eng",
		"platform": "/acme/eng/platform",
	}
	for _, u := range []*OrgUnit{acme, eng, plat} {
		if got, ok := want[u.Code]; !ok || u.Path != got {
			t.Errorf("%s 的 path = %q，want %q", u.Code, u.Path, got)
		}
		if strings.Contains(u.Path, testTenant) {
			t.Errorf("%s 的 path 泄漏了租户前缀：%q（内部主键 <tenant>:<code> 不该出现在对外字段）",
				u.Code, u.Path)
		}
	}
}

// TestGetOrgUnit_PathUsesCodes 从库里读回来也要是同一形状——创建时算对、读时
// 又拿主键拼一遍的话，这条会红。
func TestGetOrgUnit_PathUsesCodes(t *testing.T) {
	b := newTestBiz(t)
	ctx := context.Background()

	if _, err := b.CreateOrgUnit(ctx, testTenant, OrgUnit{Code: "acme", Name: "Acme", Type: "TYPE_COMPANY"}); err != nil {
		t.Fatalf("create acme: %v", err)
	}
	if _, err := b.CreateOrgUnit(ctx, testTenant, OrgUnit{Code: "eng", Name: "研发中心", Type: "TYPE_DIVISION", ParentID: "acme"}); err != nil {
		t.Fatalf("create eng: %v", err)
	}

	got, err := b.GetOrgUnit(ctx, testTenant, "eng")
	if err != nil {
		t.Fatalf("get eng: %v", err)
	}
	if want := "/acme/eng"; got.Path != want {
		t.Errorf("读回的 path = %q，want %q", got.Path, want)
	}
	// parent_id 已经由 toOrgUnit 的 codeFromKey 还原成 code，这里一并钉住，
	// 避免将来「path 修好了、parent_id 又漏了主键」。
	if got.ParentID != "acme" {
		t.Errorf("parent_id = %q，want acme（不应是 <tenant>:<code>）", got.ParentID)
	}
}