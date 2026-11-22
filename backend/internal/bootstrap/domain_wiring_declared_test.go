package bootstrap

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// domainsGenFile 是承载域清单与依赖接线的生成物文件名。判据守卫以它为界：
// 按域接线只允许出现在这里，其余本包文件一律不得手写。
const domainsGenFile = "domains.gen.go"

// TestDomainWiring_IsDeclarationDriven 钉住判据①②（新增业务域装配改动 0、
// 装配不随域增长）：
//
// 全部业务域——包括 http_only 的 auth/mfa——的 <域>.Setup(<域>.Deps{...})
// 都必须由生成物 domains.gen.go 的 setupDeclaredDomainDeps 按 appspec.json
// domains[].deps 派生。装配层只提供 DomainDepSources（固定字段集）这一个
// 取值源。
//
// 红了意味着有人把域接线写回了装配层：那时域增长又会变成「改 N 个文件」，
// 判据悄悄失效。正确姿势是把依赖写进 appspec.json 的 domains[].deps，再
// `bald gen app --spec appspec.json --adopt`。
func TestDomainWiring_IsDeclarationDriven(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatalf("glob: %v", err)
	}
	fset := token.NewFileSet()
	var offenders []string
	for _, f := range files {
		if f == domainsGenFile || strings.HasSuffix(f, "_test.go") {
			continue
		}
		af, perr := parser.ParseFile(fset, f, nil, parser.SkipObjectResolution)
		if perr != nil {
			t.Fatalf("parse %s: %v", f, perr)
		}
		ast.Inspect(af, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			sel, ok := call.Fun.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			// 域包按约定以 d 结尾（tenantd/userd/authd/mfad…），域接线只有
			// 两个入口：Setup（依赖注入）与 Domain（声明值构造函数，仅早期
			// 手写域用过）。
			pkg, ok := sel.X.(*ast.Ident)
			if !ok || !strings.HasSuffix(pkg.Name, "d") {
				return true
			}
			if sel.Sel.Name != "Setup" && sel.Sel.Name != "Domain" {
				return true
			}
			offenders = append(offenders, fset.Position(call.Pos()).String()+"  "+pkg.Name+"."+sel.Sel.Name)
			return true
		})
	}
	if len(offenders) != 0 {
		sort.Strings(offenders)
		t.Fatalf("域接线只能出现在生成物 %s 里（由 appspec.json domains[].deps 派生），装配层发现了手写接线：\n  %s\n"+
			"把依赖写进 appspec.json 的 domains[].deps，再 `bald gen app --spec appspec.json --adopt`。",
			domainsGenFile, strings.Join(offenders, "\n  "))
	}
}

// TestDomainWiring_SourcesFullyProvided 守卫 DomainDepSources 的「填满」：
// 生成物里每个被 deps.expr 引用的 src.<字段>() 都必须在 assembly.go 的
// setupDeclaredDomainDeps 字面量里被赋值。
//
// 漏一个字段不会编译失败（nil func 也满足类型），要到该域 Wire 时 nil 解引用
// 才炸——启动期崩溃且堆栈指向生成物，很难定位。这条测试把它提前到 go test。
func TestDomainWiring_SourcesFullyProvided(t *testing.T) {
	genSrc, err := os.ReadFile(domainsGenFile)
	if err != nil {
		t.Fatalf("read %s: %v", domainsGenFile, err)
	}
	used := map[string]bool{}
	for _, m := range regexp.MustCompile(`src\.([A-Z][A-Za-z0-9_]*)\(\)`).FindAllStringSubmatch(string(genSrc), -1) {
		used[m[1]] = true
	}
	if len(used) == 0 {
		t.Fatal("生成物里没有任何 deps 接线——deps 声明或生成流程断了，本守卫会变成空转")
	}

	asmSrc, err := os.ReadFile("assembly.go")
	if err != nil {
		t.Fatalf("read assembly.go: %v", err)
	}
	// 只看 setupDeclaredDomainDeps(...) 的那个字面量区间：按行扫描，从调用行
	// 到与之配对的收尾 "})"。字段名是全大写驼峰，其余代码不会误命中。
	lines := strings.Split(string(asmSrc), "\n")
	start := -1
	for i, l := range lines {
		if strings.Contains(l, "setupDeclaredDomainDeps(DomainDepSources{") {
			start = i
			break
		}
	}
	if start < 0 {
		t.Fatal("assembly.go 里没有 setupDeclaredDomainDeps(DomainDepSources{...}) 调用")
	}
	end := -1
	for i := start; i < len(lines); i++ {
		if strings.HasPrefix(lines[i], "\t})") {
			end = i
			break
		}
	}
	if end < 0 {
		t.Fatal("setupDeclaredDomainDeps 的字面量没有闭合")
	}
	block := strings.Join(lines[start:end+1], "\n")

	var missing []string
	for name := range used {
		if !regexp.MustCompile(`(?m)^\s*` + name + `:`).MatchString(block) {
			missing = append(missing, name)
		}
	}
	if len(missing) != 0 {
		sort.Strings(missing)
		t.Fatalf("DomainDepSources 缺字段赋值：%s\n生成物的 deps.expr 引用了 src.%s()，装配层必须提供对应 getter（nil 会在域 Wire 时 panic）。",
			strings.Join(missing, ", "), strings.Join(missing, "()/src."))
	}
}
