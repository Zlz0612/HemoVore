// 写实版 Boss「净化者 · 零号」：Mixamo 重甲角色（GPU 烘焙动画），骨骼上挂巨锤、护盾臂、导弹舱与胸口反应堆
import { use, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world } from '../game/world'
import { damp } from '../game/math'
import { makeUvPBR } from './realMaterials'
import { AnimCtl, ctlAttach, findExtreme, loadChar, makeAnimGeometry, makeAnimMaterials, type CharAsset } from './anim/charAsset'

// 挂点偏移（骨骼坐标系：手骨 +Y 指向手指，脊柱 +Y 向上、+Z 向前）
// 锤柄方向由落锤帧反算：让锤头正好落在前方的伤害圈中心
const GRIP_HAMMER = new THREE.Matrix4().compose(
  new THREE.Vector3(0, 0.09, 0.02),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.5, -0.08, -0.86).normalize()),
  new THREE.Vector3(1, 1, 1),
)
const GRIP_SHIELD = new THREE.Matrix4().setPosition(0.1, 0.12, 0.02)
const GRIP_PODS = new THREE.Matrix4().setPosition(0, 0.1, -0.2)
const GRIP_CORE = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.06, 0.17)

function clipTimes(a: CharAsset) {
  // 砸地：右手最低点即落锤帧
  const slamHit = findExtreme(a, 'slam', 'handR', 1, -1, 0.25, 0.9)
  // 光束：挺胸最高点
  const flexHold = findExtreme(a, 'flex', 'spine', 1, 1, 0.15, 0.7)
  return { slamHit, flexHold }
}

export function Boss() {
  const a = use(loadChar('boss'))
  const root = useRef<THREE.Group>(null!)
  const meshRef = useRef<THREE.InstancedMesh>(null!)
  const hammer = useRef<THREE.Group>(null!)
  const shield = useRef<THREE.Group>(null!)
  const pods = useRef<THREE.Group>(null!)
  const core = useRef<THREE.Group>(null!)
  const beam = useRef<THREE.Group>(null!)
  const light = useRef<THREE.PointLight>(null!)
  const st = useRef({ sink: 0, recT: 0, ctl: new AnimCtl() })

  const R = useMemo(() => {
    const { geometry, poseA, poseB } = makeAnimGeometry(a, 1)
    const { material, depth } = makeAnimMaterials(a, { roughness: 0.55, metalness: 0.35, flashColor: '#ffffff' })
    return { geometry, poseA, poseB, material, depth, T: clipTimes(a) }
  }, [a])

  const mats = useMemo(() => ({
    // 写实金属：Poly Haven metal_plate（CC0）
    armor: makeUvPBR('metal_plate', 1.5, { color: '#b4b8c0', emissive: '#000000', metalness: 0.45, envMapIntensity: 3 }),
    dark: makeUvPBR('metal_plate', 3, { color: '#4a4d55', metalness: 0.4, envMapIntensity: 2 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3.2, 4.5), toneMapped: false }),
    hazard: new THREE.MeshStandardMaterial({ color: '#8a6a12', metalness: 0.5, roughness: 0.5, emissive: '#2a1800' }),
  }), [])
  const beamMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), [])
  const cyan = useMemo(() => new THREE.Color(1.2, 3.2, 4.5), [])
  const red = useMemo(() => new THREE.Color(5, 0.4, 0.2), [])
  const tmp = useMemo(() => new THREE.Matrix4(), [])

  useFrame((_, rdt) => {
    const b = world.boss
    root.current.visible = b.active
    if (!b.active) { st.current.ctl.reset(); return }
    const dt = Math.min(rdt, 1 / 20)
    const s = st.current
    const ctl = s.ctl
    const t = world.time
    const rage = b.phase === 2 ? 1.35 : 1

    root.current.position.set(b.x, b.y - s.sink, b.z)
    root.current.rotation.y = b.yaw
    const devoured = b.state === 'devoured'
    const shrink = devoured ? Math.max(0.05, 1 - (b.devourT / 2.6) * 0.85) : 1
    root.current.scale.setScalar(b.scale * shrink * (devoured ? 1 + Math.sin(t * 50) * 0.03 : 1))
    s.sink = devoured ? s.sink + dt * 0.3 : 0

    // ── 选动画 ──
    const { slamHit, flexHold } = R.T
    if (b.state !== 'recover') s.recT = 0
    switch (b.state) {
      case 'slamWind':
        // 蓄力进度对齐落锤帧
        ctl.play('slam', 0, 0.12); ctl.time = slamHit * Math.pow(b.attackAnim, 0.85); ctl.advance(dt, 0); break
      case 'recover':
        s.recT += dt
        if (b.lastAtk === 'slam' && ctl.key === 'slam') { ctl.time = Math.min(a.clips.slam.dur - 0.01, slamHit + s.recT * 1.4); ctl.advance(dt, 0) }
        else { ctl.play('idle', 0, 0.3); ctl.advance(dt) }
        break
      case 'beamWind':
        ctl.play('flex', 0, 0.15); ctl.time = Math.min(flexHold, ctl.time + dt * rage * (flexHold / 0.85)); ctl.advance(dt, 0); break
      case 'beam':
        ctl.play('flex', flexHold, 0.1); ctl.time = flexHold + Math.sin(t * 9) * 0.03; ctl.advance(dt, 0); break
      case 'missiles': case 'summon': case 'rage':
        ctl.play('roar', 0, 0.15); ctl.advance(dt, b.state === 'missiles' ? 0.9 : 1.2); break
      case 'chargeWind':
        ctl.play('run', 0, 0.2); ctl.advance(dt, 0.25); break
      case 'charge':
        ctl.play('run', ctl.time, 0.08); ctl.advance(dt, 2.2); break
      case 'stun':
        ctl.play('stun', 0, 0.2); ctl.advance(dt); break
      case 'execute': case 'devoured':
        if (a.clips.kneel) { ctl.play('kneel', 0, 0.25); ctl.advance(dt, 1.2) } else { ctl.play('stun', 0, 0.25); ctl.advance(dt, 0.5) }
        break
      default:
        if (b.moveSpd > 0.5 && b.y <= 0) { ctl.play('walk', 0, 0.25); ctl.advance(dt, Math.min(1.6, Math.max(0.8, b.moveSpd / 3.6))) }
        else { ctl.play('idle', 0, 0.3); ctl.advance(dt) }
    }

    const m = meshRef.current
    m.setMatrixAt(0, tmp.identity())
    m.count = 1
    m.instanceMatrix.needsUpdate = true
    const flash = b.flash > 0 ? 0.9 : b.state === 'stun' ? 0.15 + 0.15 * Math.sin(t * 25) : 0
    ctl.write(a, 0, R.poseA, R.poseB, flash)
    R.poseA.needsUpdate = true; R.poseB.needsUpdate = true

    // ── 装备挂骨骼 ──
    ctlAttach(a, ctl, 'handR', hammer.current.matrix).multiply(GRIP_HAMMER)
    ctlAttach(a, ctl, 'foreL', shield.current.matrix).multiply(GRIP_SHIELD)
    ctlAttach(a, ctl, 'spine', pods.current.matrix).multiply(GRIP_PODS)
    ctlAttach(a, ctl, 'spine', core.current.matrix).multiply(GRIP_CORE)

    // 颜色：二阶段转红，眩晕闪烁
    const col = b.phase === 2 || b.state === 'execute' ? red : cyan
    mats.glow.color.copy(col)
    if (b.state === 'stun') mats.glow.color.multiplyScalar(0.25 + 0.75 * (Math.sin(t * 25) > 0 ? 1 : 0))
    mats.armor.emissive.setRGB(b.flash > 0 ? 0.6 : 0, b.flash > 0 ? 0.2 : 0, b.flash > 0 ? 0.2 : 0)
    light.current.color.copy(col).multiplyScalar(0.25)
    const beamOn = b.state === 'beam'
    light.current.intensity = damp(light.current.intensity, beamOn ? 60 : b.state === 'beamWind' ? 25 : 6, 10, dt)

    // 光束
    beam.current.visible = beamOn
    if (beamOn) {
      const f = 0.85 + Math.sin(t * 60) * 0.15
      beamMat.opacity = f
      beamMat.color.copy(col).multiplyScalar(1.4)
    }
  }, -1)

  return (
    <group ref={root} visible={false}>
      <instancedMesh ref={meshRef} args={[R.geometry, R.material, 1]} customDepthMaterial={R.depth} frustumCulled={false} castShadow receiveShadow />
      {/* 右手：巨锤（锤柄沿 +Y） */}
      <group ref={hammer} matrixAutoUpdate={false}>
        <mesh material={mats.dark} position={[0, 0.45, 0]} castShadow><cylinderGeometry args={[0.045, 0.05, 1.5, 10]} /></mesh>
        <mesh material={mats.dark} position={[0, -0.32, 0]} castShadow><cylinderGeometry args={[0.07, 0.07, 0.12, 10]} /></mesh>
        <mesh material={mats.hazard} position={[0, 1.2, 0]} castShadow><boxGeometry args={[0.32, 0.32, 0.48]} /></mesh>
        <mesh material={mats.armor} position={[0, 1.2, 0]}><boxGeometry args={[0.35, 0.15, 0.51]} /></mesh>
        <mesh material={mats.glow} position={[0, 1.2, 0.245]}><boxGeometry args={[0.22, 0.22, 0.02]} /></mesh>
        <mesh material={mats.glow} position={[0, 1.2, -0.245]}><boxGeometry args={[0.22, 0.22, 0.02]} /></mesh>
      </group>
      {/* 左前臂：护盾 */}
      <group ref={shield} matrixAutoUpdate={false}>
        <mesh material={mats.armor} castShadow><boxGeometry args={[0.06, 0.62, 0.48]} /></mesh>
        <mesh material={mats.dark} position={[0.04, 0, 0]}><boxGeometry args={[0.03, 0.5, 0.36]} /></mesh>
        <mesh material={mats.glow} position={[0.06, 0.18, 0]}><boxGeometry args={[0.01, 0.03, 0.3]} /></mesh>
      </group>
      {/* 背部：双联导弹舱 */}
      <group ref={pods} matrixAutoUpdate={false}>
        {[-1, 1].map((k) => (
          <group key={k} position={[k * 0.15, 0, 0]} rotation={[-0.35, 0, k * -0.1]}>
            <mesh material={mats.armor} castShadow><boxGeometry args={[0.15, 0.2, 0.17]} /></mesh>
            <mesh material={mats.dark} position={[0, 0.105, 0]}><boxGeometry args={[0.13, 0.02, 0.15]} /></mesh>
            {[-0.035, 0.035].map((x) => <mesh key={x} material={mats.glow} position={[x, 0.118, 0.02]}><cylinderGeometry args={[0.018, 0.018, 0.01, 8]} /></mesh>)}
          </group>
        ))}
      </group>
      {/* 胸口反应堆 */}
      <group ref={core} matrixAutoUpdate={false}>
        <mesh material={mats.dark}><cylinderGeometry args={[0.1, 0.11, 0.05, 16]} /></mesh>
        <mesh material={mats.glow} position={[0, 0.03, 0]}><cylinderGeometry args={[0.065, 0.065, 0.02, 16]} /></mesh>
      </group>
      <pointLight ref={light} position={[0, 1.7, 0.6]} distance={9} decay={1.6} intensity={6} />
      {/* 光束：胸口斜射到地面，再沿地面扫过 */}
      <group ref={beam} visible={false}>
        <BeamSeg from={[0, 1.65, 0.35]} to={[0, 0.15, 2.4]} mat={beamMat} />
        <BeamSeg from={[0, 0.15, 2.4]} to={[0, 0.15, 10]} mat={beamMat} />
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
