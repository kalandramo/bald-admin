import antfu from "@antfu/eslint-config"

// 与 frontend/ 同一套规则与代码风格（@antfu/eslint-config），开启 React 支持。
export default antfu(
  {
    react: true,
    test: true,
    stylistic: {
      indent: 2,
      quotes: "double",
      semi: false
    },
    // src/api/generated 为 orval 生成物（clean: true 随时全量重生成），不参与 lint
    // ——与 Vue 侧同口径：手改生成物没有意义，lint 它只会逼人去改生成器输出。
    ignores: ["src/api/generated/**"]
  },
  {
    rules: {
      "ts/no-use-before-define": "off",
      "node/prefer-global/process": "off",
      "style/comma-dangle": ["error", "never"],
      "style/brace-style": ["error", "1tbs"]
    }
  }
)
