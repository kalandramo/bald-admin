/**
 * 登录回跳地址白名单：只接受站内相对路径。
 * `//host` 是协议相对 URL，`/\\host` 会被浏览器解析成同样的跨域跳转，都要拒绝。
 */
export function safeRedirect(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return undefined
  }
  return value
}
