import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world } from '../game/world'
import { damp } from '../game/math'
import { makeUvPBR } from './realMaterials'

export function Boss() {
  const root = useRef<THREE.Group>(null!)
  const body = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const armL = useRef<THREE.Group>(null!)
  const legR = useRef<THREE.Group>(null!)
  const legL = useRef<THREE.Group>(null!)
  const beam = useRef<THREE.Group>(null!)
  const st = useRef({ aR: 0, aL: 0, pitch: 0, kneel: 0, sink: 0 })

  const mats = useMemo(() => ({
    // 写实金属装甲：Poly Haven metal_plate（CC0）
    armor: makeUvPBR('metal_plate', 1.5, { color: '#b4b8c0', emissive: '#000000', metalness: 0.45, envMapIntensity: 3 }),
    dark: makeUvPBR('metal_plate', 3, { color: '#4a4d55', metalness: 0.4, envMapIntensity: 2 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3.2, 4.5), toneMapped: false }),
    hazard: new THREE.MeshStandardMaterial({ color: '#8a6a12', metalness: 0.5, roughness: 0.5, emissive: '#2a1800' }),
  }), [])
  const beamMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), [])
  const cyan = useMemo(() => new THREE.Color(1.2, 3.2, 4.5), [])
  const red = useMemo(() => new THREE.Color(5, 0.4, 0.2), [])

  useFrame((_, rdt) => {
    const b = world.boss
    root.current.visible = b.active
    if (!b.active) return
    const dt = Math.min(rdt, 1 / 20)
    const s = st.current
    const t = world.time
    root.current.position.set(b.x, b.y - s.sink, b.z)
    root.current.rotation.y = b.yaw
    const devoured = b.state === 'devoured'
    const shrink = devoured ? Math.max(0.05, 1 - (b.devourT / 2.6) * 0.85) : 1
    root.current.scale.setScalar(b.scale * shrink * (devoured ? 1 + Math.sin(t * 50) * 0.03 : 1))

    // 姿态
    const w = Math.sin(b.walk * 2)
    const walkAmp = Math.min(1, b.moveSpd / 3)
    let aR = w * 0.35 * walkAmp, aL = -w * 0.35 * walkAmp, pitch = 0, kneel = 0
    switch (b.state) {
      case 'slamWind': aR = -3.0 * b.attackAnim; aL = -2.6 * b.attackAnim; pitch = -0.15 * b.attackAnim; break
      case 'recover': if (world.boss.lastAtk === 'slam') { aR = -0.9; aL = -0.8; pitch = 0.4 } break
      case 'beamWind': case 'beam': pitch = -0.1; aR = -0.4; aL = -0.4; break
      case 'missiles': aR = -1.2; aL = -1.2; pitch = -0.2; break
      case 'chargeWind': pitch = 0.45 * b.attackAnim; aR = 0.6; aL = 0.6; break
      case 'charge': pitch = 0.55; aR = 0.8; aL = 0.8; break
      case 'stun': kneel = 1; pitch = 0.5; aR = 0.3; aL = 0.4; break
      case 'execute': case 'devoured': kneel = 1; pitch = 0.75; aR = 0.1; aL = 0.2; break
      case 'summon': case 'rage': aR = -2.6 + Math.sin(t * 20) * 0.1; aL = -2.6 - Math.sin(t * 20) * 0.1; pitch = -0.3; break
    }
    s.aR = damp(s.aR, aR, 12, dt); s.aL = damp(s.aL, aL, 12, dt)
    s.pitch = damp(s.pitch, pitch, 8, dt); s.kneel = damp(s.kneel, kneel, 6, dt)
    s.sink = devoured ? s.sink + dt * 0.3 : 0
    armR.current.rotation.x = s.aR
    armL.current.rotation.x = s.aL
    body.current.rotation.x = s.pitch
    body.current.position.y = -s.kneel * 0.45
    legR.current.rotation.x = w * 0.5 * walkAmp - s.kneel * 1.2
    legL.current.rotation.x = -w * 0.5 * walkAmp + s.kneel * 0.3

    // 颜色：二阶段转红，受击闪白
    mats.glow.color.copy(b.phase === 2 || b.state === 'execute' ? red : cyan)
    if (b.state === 'stun') mats.glow.color.multiplyScalar(0.25 + 0.75 * (Math.sin(t * 25) > 0 ? 1 : 0))
    mats.armor.emissive.setRGB(b.flash > 0 ? 0.6 : 0, b.flash > 0 ? 0.2 : 0, b.flash > 0 ? 0.2 : 0)

    // 光束
    const beamOn = b.state === 'beam'
    beam.current.visible = beamOn
    if (beamOn) {
      const f = 0.85 + Math.sin(t * 60) * 0.15
      beamMat.opacity = f
      beamMat.color.copy(b.phase === 2 ? red : cyan).multiplyScalar(1.4)
    }
  }, -1)

  return (
    <group ref={root} visible={false}>
      <group ref={body}>
        {/* 躯干 + 胸口反应堆 */}
        <mesh material={mats.armor} position={[0, 1.55, 0]}><boxGeometry args={[1.1, 0.95, 0.7]} /></mesh>
        <mesh material={mats.dark} position={[0, 1.0, 0]}><boxGeometry args={[0.8, 0.4, 0.55]} /></mesh>
        <mesh material={mats.glow} position={[0, 1.6, 0.36]}><cylinderGeometry args={[0.16, 0.16, 0.05, 16]} /></mesh>
        <mesh material={mats.hazard} position={[0, 1.95, 0.2]}><boxGeometry args={[1.0, 0.12, 0.4]} /></mesh>
        {/* 肩甲 + 导弹舱 */}
        <mesh material={mats.armor} position={[-0.72, 1.95, 0]} rotation={[0, 0, 0.25]}><boxGeometry args={[0.55, 0.32, 0.75]} /></mesh>
        <mesh material={mats.armor} position={[0.72, 1.95, 0]} rotation={[0, 0, -0.25]}><boxGeometry args={[0.55, 0.32, 0.75]} /></mesh>
        <mesh material={mats.dark} position={[-0.55, 2.2, -0.15]}><boxGeometry args={[0.35, 0.3, 0.4]} /></mesh>
        <mesh material={mats.glow} position={[-0.55, 2.36, -0.15]}><boxGeometry args={[0.25, 0.02, 0.3]} /></mesh>
        {/* 头盔 + 面罩 */}
        <mesh material={mats.armor} position={[0, 2.25, 0.05]}><boxGeometry args={[0.42, 0.42, 0.46]} /></mesh>
        <mesh material={mats.glow} position={[0, 2.27, 0.29]}><boxGeometry args={[0.34, 0.06, 0.02]} /></mesh>
        {/* 右臂：巨锤 */}
        <group ref={armR} position={[-0.75, 1.85, 0]}>
          <mesh material={mats.armor} position={[0, -0.45, 0]}><boxGeometry args={[0.36, 0.9, 0.36]} /></mesh>
          <mesh material={mats.dark} position={[0, -1.05, 0]}><boxGeometry args={[0.3, 0.5, 0.3]} /></mesh>
          <mesh material={mats.dark} position={[0, -1.35, 0.4]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.06, 0.06, 1.2, 8]} /></mesh>
          <mesh material={mats.hazard} position={[0, -1.35, 1.0]}><boxGeometry args={[0.55, 0.55, 0.75]} /></mesh>
          <mesh material={mats.glow} position={[0, -1.35, 1.38]}><boxGeometry args={[0.4, 0.4, 0.02]} /></mesh>
        </group>
        {/* 左臂：护盾臂 */}
        <group ref={armL} position={[0.75, 1.85, 0]}>
          <mesh material={mats.armor} position={[0, -0.45, 0]}><boxGeometry args={[0.36, 0.9, 0.36]} /></mesh>
          <mesh material={mats.armor} position={[0.12, -1.0, 0.1]}><boxGeometry args={[0.12, 0.9, 0.7]} /></mesh>
        </group>
      </group>
      {/* 光束：胸口斜射到地面，再沿地面扫过 */}
      <group ref={beam} visible={false}>
        <BeamSeg from={[0, 1.6, 0.4]} to={[0, 0.15, 2.4]} mat={beamMat} />
        <BeamSeg from={[0, 0.15, 2.4]} to={[0, 0.15, 10]} mat={beamMat} />
      </group>
      <group ref={legR} position={[-0.32, 0.95, 0]}>
        <mesh material={mats.armor} position={[0, -0.45, 0]}><boxGeometry args={[0.4, 0.95, 0.45]} /></mesh>
        <mesh material={mats.dark} position={[0, -0.88, 0.1]}><boxGeometry args={[0.42, 0.14, 0.65]} /></mesh>
      </group>
      <group ref={legL} position={[0.32, 0.95, 0]}>
        <mesh material={mats.armor} position={[0, -0.45, 0]}><boxGeometry args={[0.4, 0.95, 0.45]} /></mesh>
        <mesh material={mats.dark} position={[0, -0.88, 0.1]}><boxGeometry args={[0.42, 0.14, 0.65]} /></mesh>
      </group>
    </group>
  )
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3()
function BeamSeg({ from, to, mat }: { from: [number, number, number]; to: [number, number, number]; mat: THREE.Material }) {
  const { pos, quat, len } = useMemo(() => {
    _a.set(...from); _b.set(...to)
    const d = _b.clone().sub(_a)
    const len = d.length()
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
    const pos = _a.clone().add(_b).multiplyScalar(0.5)
    return { pos, quat, len }
  }, [from, to])
  return (
    <group position={pos} quaternion={quat}>
      <mesh material={mat}><cylinderGeometry args={[0.2, 0.2, len, 10, 1, true]} /></mesh>
      <mesh><cylinderGeometry args={[0.06, 0.06, len, 6, 1, true]} /><meshBasicMaterial color={[6, 6, 6]} toneMapped={false} /></mesh>
    </group>
  )
}
