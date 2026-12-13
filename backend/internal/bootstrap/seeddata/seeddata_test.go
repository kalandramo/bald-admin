package seeddata

// seeddata_test.go 守住字典种子的两条不变量（见 dictSeedTypes 头注）。
//
// 为什么值得单独判：这两条都不是编译期能发现的。漏写 Enabled 时程序完全正确
// 地运行、契约也合法——只是每个客户端拿到的字典「全部停用」，而 protojson 把
// false 省略后连字段都没有，前端只能显示成「未启用」。2026-12-14 真实联调时
// 就是这么发现的（新建的条目是 true，种子的是缺字段）。

import (
	"testing"

	"google.golang.org/protobuf/encoding/protojson"

	dictv1 "github.com/kalandramo/bald-admin/api/gen/go/dict/v1"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

// TestDictSeedEnabledByDefault：种子的类型与条目默认启用，且有一条停用样本。
func TestDictSeedEnabledByDefault(t *testing.T) {
	types := dictSeedTypes()
	if len(types) == 0 {
		t.Fatal("字典类型种子为空——判据已空转")
	}
	for _, ty := range types {
		if !ty.Enabled {
			t.Errorf("类型 %q 的 Enabled 为 false：零值会被 protojson 省略，客户端看到「全部停用」", ty.ID)
		}
	}

	entries := dictSeedEntries()
	if len(entries) == 0 {
		t.Fatal("字典条目种子为空——判据已空转")
	}
	disabled := 0
	for _, e := range entries {
		switch e.ID {
		case "status:frozen":
			// 这条刻意停用：页面与契约的停用分支需要真实数据覆盖
			if e.Enabled {
				t.Errorf("条目 %q 应保持停用（否则停用分支没有真实样本）", e.ID)
			}
			disabled++
		default:
			if !e.Enabled {
				t.Errorf("条目 %q 的 Enabled 为 false（应为默认启用）", e.ID)
			}
		}
	}
	if disabled == 0 {
		t.Error("种子里没有任何停用态条目——停用分支没有真实数据覆盖")
	}
}

// TestDictSeedSurvivesProtojson：种子经 model → proto → JSON 后 enabled 仍在。
//
// 这条才是「客户端真的看得见」的判据：即使 Enabled 写成 true，若转换层漏赋值，
// 序列化结果里依然没有该字段。两头任一漏掉都会被这条抓住。
func TestDictSeedSurvivesProtojson(t *testing.T) {
	for _, ty := range dictSeedTypes() {
		if !ty.Enabled {
			continue
		}
		raw, err := protojson.Marshal(convert.DictTypeToPB(&authmodel.DictType{
			ID: ty.ID, TypeName: ty.TypeName, SortOrder: ty.SortOrder, Enabled: ty.Enabled, Remark: ty.Remark,
		}))
		if err != nil {
			t.Fatalf("marshal 类型 %q: %v", ty.ID, err)
		}
		var back dictv1.DictType
		if err := protojson.Unmarshal(raw, &back); err != nil {
			t.Fatalf("unmarshal 类型 %q: %v", ty.ID, err)
		}
		if !back.GetEnabled() {
			t.Errorf("类型 %q 经 protojson 往返后 enabled 丢失（JSON=%s）", ty.ID, raw)
		}
	}

	// 条目侧：启用的一定要留下 enabled=true
	for _, e := range dictSeedEntries() {
		if !e.Enabled {
			continue
		}
		raw, err := protojson.Marshal(convert.DictEntryToPB(&authmodel.DictEntry{
			ID: e.ID, TypeCode: e.TypeCode, Value: e.Value, Label: e.Label,
			Numeric: e.Numeric, SortOrder: e.SortOrder, Enabled: e.Enabled, Remark: e.Remark,
		}))
		if err != nil {
			t.Fatalf("marshal 条目 %q: %v", e.ID, err)
		}
		var back dictv1.DictEntry
		if err := protojson.Unmarshal(raw, &back); err != nil {
			t.Fatalf("unmarshal 条目 %q: %v", e.ID, err)
		}
		if !back.GetEnabled() {
			t.Errorf("条目 %q 经 protojson 往返后 enabled 丢失（JSON=%s）", e.ID, raw)
		}
	}
}
