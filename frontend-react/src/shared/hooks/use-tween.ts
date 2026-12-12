import { animate } from "motion"
import { useEffect, useRef, useState } from "react"
import { useShouldAnimate } from "./use-motion"

/**
 * 数值变化时用 motion（Motion 动效库, motion.dev）平滑过渡。
 * 关闭动效（系统偏好或手动暂停）直接给终值；首帧不做从 0 的计数动画。
 */
export function useTweenedNumber(target: number, durationMs = 900): number {
  const motionOn = useShouldAnimate()
  const [display, setDisplay] = useState(target)
  const shownRef = useRef(target)

  useEffect(() => {
    const from = shownRef.current
    if (from === target) {
      return
    }
    if (!motionOn) {
      shownRef.current = target
      setDisplay(target)
      return
    }
    // 被打断的动画从当前显示值出发，不跳变
    const controls = animate(from, target, {
      duration: durationMs / 1000,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (value) => {
        shownRef.current = value
        setDisplay(value)
      }
    })
    return () => controls.stop()
  }, [target, motionOn, durationMs])

  return display
}
