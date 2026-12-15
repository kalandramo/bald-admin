package gin

// tenant_status_test.go 钉住租户状态的**写路径**：gin 必须把 proto 枚举剥成 biz 认识的裸名。
//
// 反例是 2026-12-15 联调实测到的：`PUT /v1/tenant/{id} {"status":"STATUS_OFF"}` 返回
// 400 `tenant/invalid_status`。根因是 gin 传的是 `req.GetStatus().String()`
// （"STATUS_OFF"），而 biz.Update 的 switch 只接受裸名 "ON"/"OFF"/"FREEZE"。
//
// 严重性：客户端只能按契约发枚举形状（OpenAPI 里就是这个），所以**这条路径此前
// 100% 不可用**——不是边角，「改租户状态」这个功能整体失效。
//
// 写成函数而不是内联，正是为了能在这里直接测：它只在真起服务时才暴露，那正是它
// 长期没被发现的原因。

import (
	"testing"

	tenantv1 "github.com/kalandramo/bald-admin/api/gen/go/tenant/v1"
)

func TestTenantStatusString_StripsPrefix(t *testing.T) {
	cases := []struct {
		in   tenantv1.Tenant_Status
		want string
	}{
		// 这三个是 biz.Update 的 switch 唯一接受的写法
		{tenantv1.Tenant_STATUS_ON, "ON"},
		{tenantv1.Tenant_STATUS_OFF, "OFF"},
		{tenantv1.Tenant_STATUS_FREEZE, "FREEZE"},
		// UNSPECIFIED 表示「不改」，必须给空串（不是 "STATUS_UNSPECIFIED"）
		{tenantv1.Tenant_STATUS_UNSPECIFIED, ""},
	}
	for _, tc := range cases {
		if got := tenantStatusString(tc.in); got != tc.want {
			t.Errorf("tenantStatusString(%v) = %q，want %q", tc.in, got, tc.want)
		}
	}
}

// TestTenantStatusString_MatchesBizSwitch 把「gin 产出」与「biz 接受」对上：
// 任何一个非空产出都必须在 biz 的白名单里，否则写路径就是坏的。
func TestTenantStatusString_MatchesBizSwitch(t *testing.T) {
	// 与 internal/apiserver/biz/v1/tenant.tenant.go 的 Update switch 同源
	// （biz 侧的常量没有导出，这里是刻意的交叉核对而不是引用）
	accepted := map[string]bool{"ON": true, "OFF": true, "FREEZE": true}
	for _, st := range []tenantv1.Tenant_Status{
		tenantv1.Tenant_STATUS_ON,
		tenantv1.Tenant_STATUS_OFF,
		tenantv1.Tenant_STATUS_FREEZE,
	} {
		got := tenantStatusString(st)
		if !accepted[got] {
			t.Errorf("gin 产出 %q 不在 biz 接受集合里——这条状态永远更新不了", got)
		}
	}
}
