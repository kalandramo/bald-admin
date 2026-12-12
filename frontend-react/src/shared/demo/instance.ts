import type { DemoWorld } from "./world"
import { createDemoWorld } from "./world"

let instance: DemoWorld | null = null

/** 演示世界全站只建一个：切页面不重置，回来时数据接着走 */
export function getDemoWorld(): DemoWorld {
  instance ??= createDemoWorld()
  return instance
}
