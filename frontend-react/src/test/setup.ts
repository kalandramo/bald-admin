import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"
import "@testing-library/jest-dom/vitest"

afterEach(() => {
  cleanup()
})

/**
 * jsdom 不实现 `<dialog>` 的 `showModal()` / `close()`（只提供元素与 `open` 属性）。
 *
 * 本仓的对话框（新建/编辑/删除确认）都走 `dialogRef.current.showModal()`，缺这两
 * 个方法时 effect 抛 TypeError、对话框永远不 open —— 于是「对话框里的文案」这类
 * 判据**一条也测不到**（2026-12-14 给组织单元页写判据时才发现：此前三页的
 * 删除确认框都处在未覆盖状态）。
 *
 * polyfill 只落在 `HTMLDialogElement.prototype` 上，作用面精确：设置 `open`
 * 属性并派发原生语义的 `close` 事件，足以让 role="dialog" 可查询、`onClose` 可触发。
 */
if (typeof HTMLDialogElement !== "undefined") {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void
    close?: (returnValue?: string) => void
  }

  if (typeof proto.showModal !== "function") {
    proto.showModal = function showModal(this: HTMLDialogElement): void {
      this.open = true
    }
  }

  if (typeof proto.close !== "function") {
    proto.close = function close(this: HTMLDialogElement, returnValue?: string): void {
      if (returnValue !== undefined) {
        this.returnValue = returnValue
      }
      if (!this.open) {
        return
      }
      this.open = false
      this.dispatchEvent(new Event("close"))
    }
  }
}
