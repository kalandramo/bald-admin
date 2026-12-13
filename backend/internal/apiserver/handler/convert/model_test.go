package convert

// model_test.go 锁定 splitCSV 的行为（permission 域 MenuIDs 解析的唯一实现）。
//
// 该函数由 gin 的 splitCSVStrings 与 grpc 的 splitPermissionCSV 合并而来，
// 三者实现逐字同构；本测试锁定合并后的等价语义，防止后续改动漂移。

import (
	"testing"

	menuv1 "github.com/kalandramo/bald-admin/api/gen/go/menu/v1"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

func TestSplitCSV(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want []string
	}{
		{"空串返回 nil", "", nil},
		{"单个值", "1", []string{"1"}},
		{"常规多值", "1,2,3", []string{"1", "2", "3"}},
		{"中间空段被丢弃", "1,,3", []string{"1", "3"}},
		{"末尾逗号", "1,2,", []string{"1", "2"}},
		{"开头逗号", ",1", []string{"1"}},
		{"全逗号返回 nil", ",,,", nil},
		{"非纯数字段", "menu-a,menu-b", []string{"menu-a", "menu-b"}},
		{"不做 trim（锁定既有语义）", " 1 , 2 ", []string{" 1 ", " 2 "}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := splitCSV(tc.in)
			if len(got) != len(tc.want) {
				t.Fatalf("splitCSV(%q) = %#v（len %d），want %#v（len %d）",
					tc.in, got, len(got), tc.want, len(tc.want))
			}
			for i := range got {
				if got[i] != tc.want[i] {
					t.Fatalf("splitCSV(%q)[%d] = %q，want %q", tc.in, i, got[i], tc.want[i])
				}
			}
		})
	}
}

// TestPermissionToPB_MenuIDsCSV 端到端核对 MenuIDs CSV → repeated 字段。
// 空段丢弃是 PermissionToPB 链路上的真实行为（loadPolicy 装载前会经过它）。
func TestPermissionToPB_MenuIDsCSV(t *testing.T) {
	pb := PermissionToPB(&authmodel.Permission{
		ID: "perm-1", Name: "菜单权限", MenuIDs: "menu-a,menu-b,,menu-c",
	})

	if got := pb.GetId(); got != "perm-1" {
		t.Fatalf("Id = %q，want %q", got, "perm-1")
	}
	want := []string{"menu-a", "menu-b", "menu-c"}
	if len(pb.GetMenuIds()) != len(want) {
		t.Fatalf("MenuIds = %#v，want %#v", pb.GetMenuIds(), want)
	}
	for i, w := range want {
		if pb.GetMenuIds()[i] != w {
			t.Fatalf("MenuIds[%d] = %q，want %q", i, pb.GetMenuIds()[i], w)
		}
	}
}

// TestPermissionToPB_EmptyMenuIDs 空 MenuIDs 应产出 nil repeated（不发空串元素）。
func TestPermissionToPB_EmptyMenuIDs(t *testing.T) {
	pb := PermissionToPB(&authmodel.Permission{ID: "perm-2"})
	if got := pb.GetMenuIds(); len(got) != 0 {
		t.Fatalf("空 MenuIDs 应产出 0 个元素，实得 %#v", got)
	}
}

// TestMenuToPB_TypeStatusFromBareNames 钉住菜单枚举的读路径。
//
// 反例是真实发生过的：MenuToPB 直接查 menuv1.Menu_Type_value["CATALOG"]，而 proto
// 枚举名是 "TYPE_CATALOG" —— 全部 miss，type/status 恒为 0，protojson 省略字段，
// 于是 GET /v1/menu 返回的每个节点都没有类型与状态（2026-12-14 起 React 菜单页
// 联调时发现：真实数据里所有节点都被渲染成「未知」类型）。
//
// 同时也锁住「裸名与带前缀名都能认」这一点：写入路径产出的就是裸名。
func TestMenuToPB_TypeStatusFromBareNames(t *testing.T) {
	cases := []struct {
		typ, status string
		wantType    menuv1.Menu_Type
		wantStatus  menuv1.Menu_Status
	}{
		{"CATALOG", "ON", menuv1.Menu_TYPE_CATALOG, menuv1.Menu_STATUS_ON},
		{"MENU", "OFF", menuv1.Menu_TYPE_MENU, menuv1.Menu_STATUS_OFF},
		{"BUTTON", "ON", menuv1.Menu_TYPE_BUTTON, menuv1.Menu_STATUS_ON},
		// 已带前缀的值也接受（历史上有人直接存枚举名）
		{"TYPE_MENU", "STATUS_OFF", menuv1.Menu_TYPE_MENU, menuv1.Menu_STATUS_OFF},
		// 空值/未知值不猜，落到 UNSPECIFIED
		{"", "", menuv1.Menu_TYPE_UNSPECIFIED, menuv1.Menu_STATUS_UNSPECIFIED},
		{"WHATEVER", "NOPE", menuv1.Menu_TYPE_UNSPECIFIED, menuv1.Menu_STATUS_UNSPECIFIED},
	}
	for _, tc := range cases {
		t.Run(tc.typ+"/"+tc.status, func(t *testing.T) {
			pb := MenuToPB(&authmodel.Menu{ID: "m", Type: tc.typ, Status: tc.status})
			if pb.GetType() != tc.wantType {
				t.Errorf("type %q → %v，want %v", tc.typ, pb.GetType(), tc.wantType)
			}
			if pb.GetStatus() != tc.wantStatus {
				t.Errorf("status %q → %v，want %v", tc.status, pb.GetStatus(), tc.wantStatus)
			}
		})
	}
}

// TestMenuToPBTree_CarriesTypeStatusDeep 递归层同样带上枚举（子节点是本次缺陷
// 最容易漏的地方：只看根节点会以为修好了）。
func TestMenuToPBTree_CarriesTypeStatusDeep(t *testing.T) {
	root := &authmodel.Menu{
		ID: "m-root", Type: "CATALOG", Status: "ON",
		Children: []*authmodel.Menu{
			{ID: "m-child", Type: "MENU", Status: "OFF", ParentID: "m-root"},
		},
	}
	pb := MenuToPBTree(root)
	if pb.GetType() != menuv1.Menu_TYPE_CATALOG {
		t.Fatalf("root type = %v", pb.GetType())
	}
	if len(pb.GetChildren()) != 1 {
		t.Fatalf("children = %d", len(pb.GetChildren()))
	}
	child := pb.GetChildren()[0]
	if child.GetType() != menuv1.Menu_TYPE_MENU || child.GetStatus() != menuv1.Menu_STATUS_OFF {
		t.Fatalf("child type/status = %v/%v，want TYPE_MENU/STATUS_OFF", child.GetType(), child.GetStatus())
	}
}
