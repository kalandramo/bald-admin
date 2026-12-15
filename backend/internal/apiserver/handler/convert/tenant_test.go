package convert

// tenant_test.go 钉住租户状态的**读路径**：两种存储写法都要能还原成同一个枚举。
//
// 反例是 2026-12-15 联调实测到的：`GET /v1/tenant` 返回的 3 个租户**全都没有
// status 字段**，新建的租户也一样。根因是 `TenantToPB` 直接查
// `Tenant_Status_value[t.Status]`，而存储侧写的是裸名（"ON"），枚举名带前缀
// （"STATUS_ON"）——全部 miss → 零值 → protojson 省略字段。
//
// 为什么强调「两种都认」而不是「改成查裸名」：本仓各域约定不一致（菜单/字典/租户
// 存裸名，组织/职位存带前缀名）。收窄到一种写法会让「将来某域统一约定」变成事故。
// 未知值仍落 UNSPECIFIED，不猜。

import (
	"testing"

	tenantv1 "github.com/kalandramo/bald-admin/api/gen/go/tenant/v1"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

func TestTenantToPB_StatusFromBareAndPrefixed(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want tenantv1.Tenant_Status
	}{
		{"裸名 ON（种子与 gin 写侧）", "ON", tenantv1.Tenant_STATUS_ON},
		{"裸名 OFF", "OFF", tenantv1.Tenant_STATUS_OFF},
		{"裸名 FREEZE", "FREEZE", tenantv1.Tenant_STATUS_FREEZE},
		{"带前缀（若某处写的是枚举名）", "STATUS_ON", tenantv1.Tenant_STATUS_ON},
		{"空串（未设置）", "", tenantv1.Tenant_STATUS_UNSPECIFIED},
		{"脏值不猜", "PAUSED", tenantv1.Tenant_STATUS_UNSPECIFIED},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pb := TenantToPB(&authmodel.Tenant{ID: "t", Name: "n", Status: tc.in})
			if got := pb.GetStatus(); got != tc.want {
				t.Fatalf("status %q → %v，want %v", tc.in, got, tc.want)
			}
		})
	}
}

// TestTenantToPB_StatusSurvivesWireShape 关键一条：`status` 是 ON 时，protojson
// 必须**输出**这个字段（而不是因为零值被省略）。判据直接比枚举值名。
func TestTenantToPB_StatusSurvivesWireShape(t *testing.T) {
	for bare, wireName := range map[string]string{
		"ON":     "STATUS_ON",
		"OFF":    "STATUS_OFF",
		"FREEZE": "STATUS_FREEZE",
	} {
		pb := TenantToPB(&authmodel.Tenant{ID: "t", Name: "n", Status: bare})
		if got := pb.GetStatus().String(); got != wireName {
			t.Errorf("存储 %q → wire 值名 %q，want %q", bare, got, wireName)
		}
	}
}