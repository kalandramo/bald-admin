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
    }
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
