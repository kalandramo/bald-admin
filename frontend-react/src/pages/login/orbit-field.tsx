import { useEffect, useState } from "react"
import { createRandom } from "@/shared/demo/random"
import { usePrefersReducedMotion } from "@/shared/hooks/use-motion"
import { clamp, easeOutExpo, lerp } from "@/shared/lib/chart"

interface Particle {
  /** 轨道半径，相对最大半径的 0..1 */
  readonly radius: number
  readonly angle: number
  /** 入场期间转过的弧度 */
  readonly speed: number
  readonly size: number
  readonly tone: 0 | 1 | 2
  readonly originX: number
  readonly originY: number
  /** 越靠外层越晚就位，形成由内向外铺开的节奏 */
  readonly delay: number
}

/** 墨灰、琥珀、钢蓝的占比：多数安静，少数点亮 */
const TONES = ["#908b86", "#ffb825", "#97b6cb"] as const
const RING_RADII = [0.3, 0.56, 0.86] as const
const ENTRANCE_MS = 3400
const TILT = 0.36

function createParticles(): Particle[] {
  const random = createRandom(20261211)
  const TONES_WEIGHTED = [
    [0 as const, 62],
    [1 as const, 24],
    [2 as const, 14]
  ] as const
  const particles: Particle[] = []
  for (let index = 0; index < 520; index += 1) {
    const radius = 0.2 + 0.8 * random.next() ** 0.62
    const originAngle = random.next() * Math.PI * 2
    const originDistance = 0.2 + random.next() * 1.3
    particles.push({
      radius,
      angle: random.next() * Math.PI * 2,
      speed: (0.5 + random.next() * 0.5) * (1.15 - radius * 0.5) * 2.4,
      size: 0.7 + random.next() * 1.5,
      tone: random.weighted(TONES_WEIGHTED),
      originX: Math.cos(originAngle) * originDistance,
      originY: Math.sin(originAngle) * originDistance,
      delay: radius * 0.28 + random.next() * 0.12
    })
  }
  return particles
}

const PARTICLES = createParticles()

function draw(context: CanvasRenderingContext2D, width: number, height: number, progress: number): void {
  context.clearRect(0, 0, width, height)
  const cx = width * 0.5
  const cy = height * 0.55
  const maxRadius = Math.min(width, height) * 0.47

  context.lineWidth = 1
  RING_RADII.forEach((radius, index) => {
    const alpha = clamp(progress * 3.2 - index * 0.5, 0, 1)
    if (alpha <= 0) {
      return
    }
    context.strokeStyle = `rgba(69, 66, 62, ${(0.9 * alpha).toFixed(3)})`
    context.beginPath()
    context.ellipse(cx, cy, maxRadius * radius, maxRadius * radius * TILT, 0, 0, Math.PI * 2)
    context.stroke()
  })

  for (const particle of PARTICLES) {
    const local = clamp((progress - particle.delay) / (1 - particle.delay), 0, 1)
    if (local <= 0) {
      continue
    }
    const eased = easeOutExpo(local)
    const angle = particle.angle + particle.speed * eased
    const orbitX = Math.cos(angle) * particle.radius
    const orbitY = Math.sin(angle) * particle.radius * TILT
    const x = lerp(particle.originX, orbitX, eased)
    const y = lerp(particle.originY, orbitY, eased)
    // 靠近观察者的一侧（sin 为正）更亮更大，压扁的环才有纵深
    const depth = 0.6 + 0.4 * Math.sin(angle)
    context.globalAlpha = eased * (0.3 + 0.55 * depth)
    context.fillStyle = TONES[particle.tone]
    context.beginPath()
    context.arc(cx + x * maxRadius, cy + y * maxRadius, particle.size * (0.7 + 0.5 * depth), 0, Math.PI * 2)
    context.fill()
  }

  // 核心在粒子基本就位后亮起
  if (progress > 0.6) {
    const alpha = (progress - 0.6) / 0.4
    context.globalAlpha = alpha
    context.fillStyle = TONES[1]
    context.beginPath()
    context.arc(cx, cy, 3.4, 0, Math.PI * 2)
    context.fill()
  }
  context.globalAlpha = 1
}

/**
 * 登录页背景：粒子从散乱归位到三条轨道上，约 3 秒后静止。
 * 入场结束后画面不再持续运动——没有暂停按钮的页面不该有停不下来的动画。
 */
export function OrbitField() {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const reducedMotion = usePrefersReducedMotion()

  useEffect(() => {
    if (canvas === null) {
      return
    }
    const context = canvas.getContext("2d")
    if (context === null) {
      return
    }

    const startedAt = performance.now()
    let frame = 0
    let settled = false

    const render = (elapsed: number): void => {
      const bounds = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.round(bounds.width)
      const height = Math.round(bounds.height)
      const pixelWidth = Math.round(width * dpr)
      const pixelHeight = Math.round(height * dpr)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw(context, width, height, reducedMotion
        ? 1
        : clamp(elapsed / ENTRANCE_MS, 0, 1))
    }

    const step = (now: number): void => {
      const elapsed = now - startedAt
      render(elapsed)
      if (elapsed < ENTRANCE_MS) {
        frame = requestAnimationFrame(step)
      } else {
        settled = true
      }
    }
    frame = requestAnimationFrame(step)

    const observer = new ResizeObserver(() => {
      // 入场结束后尺寸变化只需重画终态；入场中下一帧会自然跟上
      if (settled || reducedMotion) {
        render(ENTRANCE_MS)
      }
    })
    observer.observe(canvas)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [canvas, reducedMotion])

  return <canvas ref={setCanvas} aria-hidden="true" className="absolute inset-0 size-full" />
}
