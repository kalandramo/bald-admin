import type { Group, Mesh } from "three"
import { Canvas, useFrame } from "@react-three/fiber"
import { Component, useEffect, useMemo, useRef, useState } from "react"
import { BufferGeometry, DoubleSide, EdgesGeometry, Float32BufferAttribute, IcosahedronGeometry } from "three"
import { createRandom } from "@/shared/demo/random"
import { subscribeEvents } from "@/shared/events/bus"

/**
 * 活动核心：线框多面体 + 粒子壳 + 事件脉冲环。
 * 只在有 WebGL 的浏览器里出现；关闭动效时退化为一张静止的构型。
 */

const PULSE_LIFE_MS = 1600
const PULSE_SLOTS = 6
const PULSE_SLOT_IDS = Array.from({ length: PULSE_SLOTS }, (_, index) => `pulse-${index}`)

interface PulseSlot {
  bornAt: number | null
}

function CoreGroup({ animate }: { readonly animate: boolean }) {
  const groupRef = useRef<Group>(null)

  const inner = useMemo(() => new EdgesGeometry(new IcosahedronGeometry(1, 1)), [])
  const outer = useMemo(() => new EdgesGeometry(new IcosahedronGeometry(1.55, 1)), [])

  // 经 geometry prop 挂载的 three 对象不在 R3F 的卸载清理范围内，必须自己 dispose
  useEffect(() => () => {
    inner.dispose()
    outer.dispose()
  }, [inner, outer])

  useFrame((_, delta) => {
    if (animate && groupRef.current !== null) {
      groupRef.current.rotation.y += delta * 0.18
    }
  })

  return (
    <group ref={groupRef} rotation={[0.32, 0, 0.1]}>
      <lineSegments geometry={inner}>
        <lineBasicMaterial color="#c38323" transparent opacity={0.85} />
      </lineSegments>
      <lineSegments geometry={outer}>
        <lineBasicMaterial color="#45423e" transparent opacity={0.9} />
      </lineSegments>
      <Points />
      <Pulses animate={animate} />
    </group>
  )
}

function Points() {
  const geometry = useMemo(() => {
    const random = createRandom(77)
    const count = 180
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      // 球面均匀分布
      const u = random.next() * 2 - 1
      const theta = random.next() * Math.PI * 2
      const r = 1.85 * Math.sqrt(1 - u * u)
      positions[i * 3] = r * Math.cos(theta)
      positions[i * 3 + 1] = 1.85 * u
      positions[i * 3 + 2] = r * Math.sin(theta)
    }
    const shell = new BufferGeometry()
    shell.setAttribute("position", new Float32BufferAttribute(positions, 3))
    return shell
  }, [])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <points geometry={geometry}>
      <pointsMaterial color="#97b6cb" size={0.035} transparent opacity={0.75} sizeAttenuation />
    </points>
  )
}

function Pulses({ animate }: { readonly animate: boolean }) {
  const ringsRef = useRef<(Mesh | null | undefined)[]>([])
  const slotsRef = useRef<PulseSlot[]>(Array.from({ length: PULSE_SLOTS }, () => ({ bornAt: null })))

  useEffect(() => {
    if (!animate) {
      return
    }
    return subscribeEvents((events) => {
      // 一批事件只放一枚脉冲，避免高频轮询时环叠环
      if (events.length === 0) {
        return
      }
      const slot = slotsRef.current.find(entry => entry.bornAt === null)
      if (slot !== undefined) {
        slot.bornAt = performance.now()
      }
    })
  }, [animate])

  useFrame(() => {
    const now = performance.now()
    slotsRef.current.forEach((slot, index) => {
      const mesh = ringsRef.current[index]
      if (mesh == null) {
        return
      }
      if (slot.bornAt === null) {
        mesh.visible = false
        return
      }
      const age = (now - slot.bornAt) / PULSE_LIFE_MS
      if (age >= 1) {
        slot.bornAt = null
        mesh.visible = false
        return
      }
      mesh.visible = true
      const scale = 1 + age * 1.5
      mesh.scale.set(scale, scale, 1)
      if (!Array.isArray(mesh.material)) {
        mesh.material.opacity = 0.55 * (1 - age)
      }
    })
  })

  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      {
        PULSE_SLOT_IDS.map((id, index) => (
          <mesh
            key={id}
            ref={(node) => {
              ringsRef.current[index] = node
            }}
            visible={false}
          >
            <ringGeometry args={[1.05, 1.1, 48]} />
            <meshBasicMaterial color="#ffb825" transparent opacity={0.55} side={DoubleSide} />
          </mesh>
        ))
      }
    </group>
  )
}

class WebGLBoundary extends Component<{ readonly children: React.ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override render() {
    if (this.state.failed) {
      return <StaticFallback />
    }
    return this.props.children
  }
}

/** WebGL 不可用时的等价静态图：同心环 + 中心点，信息不丢 */
function StaticFallback() {
  return (
    <svg viewBox="0 0 200 200" className="size-full" role="img" aria-label="活动核心示意（当前浏览器未启用 WebGL）">
      <circle cx="100" cy="100" r="52" fill="none" stroke="#c38323" strokeWidth="1.5" opacity="0.85" />
      <circle cx="100" cy="100" r="80" fill="none" stroke="#45423e" strokeWidth="1" />
      <circle cx="100" cy="100" r="3.5" fill="#ffb825" />
      {Array.from({ length: 12 }, (_, index) => {
        const angle = (index / 12) * Math.PI * 2
        return <circle key={index} cx={100 + 80 * Math.cos(angle)} cy={100 + 80 * Math.sin(angle)} r="1.6" fill="#97b6cb" />
      })}
    </svg>
  )
}

export function ActivityCore({ animate }: { readonly animate: boolean }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)

  return (
    <div ref={setContainer} className="h-full min-h-40 w-full">
      {container !== null && (
        <WebGLBoundary>
          <Canvas
            dpr={[1, 1.5]}
            frameloop={animate ? "always" : "demand"}
            camera={{
              position: [0, 0.7, 4.2],
              fov: 50
            }}
            gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
            style={{ background: "transparent" }}
          >
            <CoreGroup animate={animate} />
          </Canvas>
        </WebGLBoundary>
      )}
    </div>
  )
}
