import { useSyncExternalStore } from "react"
import { create } from "zustand"

const MOTION_KEY = "bald-admin-react.motion-paused"

function readStoredPaused(): boolean {
  try {
    return window.localStorage.getItem(MOTION_KEY) === "1"
  } catch {
    return false
  }
}

interface MotionState {
  readonly paused: boolean
  toggle: () => void
}

/** 用户手动暂停的连续动效。选择会记住，大屏刷新后不用再点一次 */
export const useMotionStore = create<MotionState>()(set => ({
  paused: readStoredPaused(),
  toggle: () => {
    set((state) => {
      const paused = !state.paused
      try {
        if (paused) {
          window.localStorage.setItem(MOTION_KEY, "1")
        } else {
          window.localStorage.removeItem(MOTION_KEY)
        }
      } catch {
        // 存储不可用时只保留内存态
      }
      return { paused }
    })
  }
}))

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

function subscribeReducedMotion(callback: () => void): () => void {
  const media = window.matchMedia(REDUCED_MOTION_QUERY)
  media.addEventListener("change", callback)
  return () => {
    media.removeEventListener("change", callback)
  }
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches
  )
}

/** 连续动效的总开关：用户手动暂停，或系统开了「减弱动态效果」时为 false */
export function useShouldAnimate(): boolean {
  const paused = useMotionStore(state => state.paused)
  const reduced = usePrefersReducedMotion()
  return !paused && !reduced
}
