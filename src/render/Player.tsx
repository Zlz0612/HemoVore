// 主角（写实版）：Mixamo Mutant + 烘焙动画；血刃 / 血爪 / 骨刺挂在骨骼上，血触手保留程序化
import { use, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { WEAPONS, type AnimKey, type WeaponId } from '../game/weapons'
import { world } from '../game/world'
import { PropMeshes, RIGHT_PROPS, WHIP_SEGS, useWeaponGeos, writeWhip } from './weaponMeshes'
import { angleDiff, damp, TAU } from '../game/math'
import { makeBloodLiquid } from './materials'
import { AnimCtl, ctlAttach, findExtreme, loadChar, makeAnimGeometry, makeAnimMaterials, type CharAsset } from './anim/charAsset'

const ease = (x: number) => 1 - Math.pow(1 - x, 3)

interface AtkClip { key: string; start: number; hit: number; end: number }
/** 每种动作对应的片段区间：start → 出手帧 hit → end */
function atkClips(a: CharAsset): Record<AnimKey, AtkClip> {
  const seg = (key: string, hit: number, pre: number, post: number): AtkClip => ({ key, hit, start: Math.max(0, hit - pre), end: Math.min(a.clips[key].dur - 0.01, hit + post) })
  const swipeR = findExtreme(a, 'swipe', 'handR', 2, 1, 0, 0.5)
  const swipeL = findExtreme(a, 'swipe', 'handL', 2, 1, 0.35, 1)
  const punch = findExtreme(a, 'punch', 'handR', 2, 1, 0, 0.8)
  const jump = findExtreme(a, 'jump', 'handR', 1, -1, 0.3, 0.9)
  return {
    swipeR: seg('swipe', swipeR, 0.45, 0.45), swipeL: seg('swipe', swipeL, 0.45, 0.45),
    bigR: seg('punch', punch, 0.4, 0.45), bigL: seg('swipe', swipeL, 0.45, 0.45),
    slam: seg('jump', jump, 0.7, 0.6), spin: seg('swipe', swipeR, 0.5, 0.6),
    thrust: seg('punch', punch, 0.35, 0.4), shoot: seg('punch', punch, 0.16, 0.22),
  }
}

// 道具握持：Mixamo 手骨 +Y 沿手指方向、+X 大致朝前。
// 血刃：从手腕长出，指向前外侧，垂手时刀尖离地、挥砍时横扫
const GRIP_BLADE = new THREE.Matrix4().compose(
  new THREE.Vector3(0.03, 0.06, -0.02),
  new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0.55, 0.45, -0.6).normalize()), // 刀身方向：手背前方 + 外侧 + 少量沿手指
  new THREE.Vector3(0.5, 0.5, 0.5),
)
const GRIP_CLAW = new THREE.Matrix4().makeRotationX(Math.PI).setPosition(0, 0.1, 0)
const GRIP_SPIKES = new THREE.Matrix4()

export function Player() {
  const a = use(loadChar('mutant'))
  const root = useRef<THREE.Group>(null!)
  const meshRef = useRef<THREE.InstancedMesh>(null!)
  const props = useRef<Partial<Record<WeaponId, THREE.Group>>>({})
  const fangL = useRef<THREE.Group>(null!)
  const whip = useRef<THREE.InstancedMesh>(null!)
  const clawR = useRef<THREE.Group>(null!)
  const clawL = useRef<THREE.Group>(null!)
  const spikes = useRef<THREE.Group>(null!)
  const tendrils = useRef<THREE.InstancedMesh>(null!)
  const light = useRef<THREE.PointLight>(null!)
  const st = useRef({ vis: 1, spin: 0, deadT: 0, ctl: new AnimCtl() })

  const R = useMemo(() => {
    const { geometry, poseA, poseB } = makeAnimGeometry(a, 1)
    const { material, depth } = makeAnimMaterials(a, { roughness: 0.62, flashColor: '#ff2a1c' })
    return { geometry, poseA, poseB, material, depth, atk: atkClips(a) }
  }, [a])
  const liquid = useMemo(() => makeBloodLiquid(1.6), [])
  const G = useWeaponGeos()
  const bone = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d8c8b0', roughness: 0.55, metalness: 0.05 }), [])
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.3), toneMapped: false }), [])
  const segGeo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 6), [])
  const tendrilGeo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), [])
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), v: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() }), [])

  useFrame((_, rdt) => {
    const p = world.player
    const dt = Math.min(rdt, 1 / 20) * (world.hitstop > 0 ? 0.08 : 1)
    const s = st.current
    const ctl = s.ctl
    const t = world.time

    // ── 选动画 ──
    let flash = 0.02 + (p.blood / 100) * 0.05
    let spinYaw = 0
    if (p.dead) {
      s.deadT += dt
      ctl.play('die', 0, 0.12); ctl.time = Math.min(s.deadT, a.clips.die.dur - 0.01)
      ctl.advance(dt, 0)
    } else {
      s.deadT = 0
      if (p.devourT >= 0) { ctl.play('flex', 0.6, 0.1); ctl.advance(dt, 1.6); flash = 0.35 + Math.abs(Math.sin(t * 30)) * 0.3 }
      else if (p.novaT >= 0) { ctl.play('roar', 0.9, 0.08); ctl.advance(dt, 1.8); flash = 0.6 }
      else if (p.atkActive) {
        const def = WEAPONS[p.weapon].combo[p.atkStep]
        const c = R.atk[def.anim]
        const tt = p.atkT
        const time = tt < def.hitAt
          ? c.start + (c.hit - c.start) * Math.pow(tt / def.hitAt, 0.8)
          : c.hit + (c.end - c.hit) * ease(Math.min(1, (tt - def.hitAt) / (def.dur - def.hitAt)))
        // 同一片段的连续两段攻击：强制重新淡入，避免跳帧
        if (ctl.key === c.key && Math.abs(ctl.time - time) > 0.3) { ctl.key = ''; }
        ctl.play(c.key, time, 0.07)
        ctl.time = time
        ctl.advance(dt, 0)
        if (def.spin) spinYaw = -TAU * ease(Math.min(1, tt / def.dur))
      } else if (p.dashT > 0) { ctl.play('run', ctl.time, 0.06); ctl.advance(dt, 2.4) }
      else if (p.moveSpd > 0.5) { ctl.play('run', 0, 0.18); ctl.advance(dt, Math.min(1.7, Math.max(0.7, p.moveSpd / 6.5)) * p.gait) }
      else { ctl.play('idle', 0, 0.3); ctl.advance(dt) }
      if (p.hurtT > 0) flash = 1
    }

    // ── 根节点 ──
    root.current.position.set(p.x, 0, p.z)
    // 整个人是一套动作，腿不能单独转：侧着跑时让身体朝移动方向偏一半
    root.current.rotation.set(0, p.face + angleDiff(p.face, p.hip) * 0.5 + spinYaw, p.lean)
    s.vis = damp(s.vis, p.dead && s.deadT > 2.5 ? 0 : 1, 3, dt)
    root.current.scale.setScalar(p.size * (0.2 + 0.8 * s.vis) + 0.0001)
    root.current.visible = s.vis > 0.02

    const m = meshRef.current
    m.setMatrixAt(0, tmp.m.identity())
    m.count = 1
    m.instanceMatrix.needsUpdate = true
    ctl.write(a, 0, R.poseA, R.poseB, flash)
    R.poseA.needsUpdate = true; R.poseB.needsUpdate = true

    // ── 血武器挂骨骼 ──
    const W = p.weapon
    const alive = !p.dead
    const grow = (1 + (world.owned.claw ?? 0) * 0.05) * (p.formT > 0 ? 1 - p.formT * 3 : 1)
    for (const id of RIGHT_PROPS.concat('cannon')) {
      const g = props.current[id]
      if (!g) continue
      g.visible = alive && W === id && !(id === 'scythe' && p.boomerangOut)
      if (!g.visible) continue
      ctlAttach(a, ctl, 'handR', g.matrix).multiply(id === 'cannon' ? GRIP_CLAW : GRIP_BLADE)
      g.matrix.multiply(tmp.m.makeScale(grow, grow, grow))
    }
    fangL.current.visible = alive && W === 'fangs'
    if (fangL.current.visible) ctlAttach(a, ctl, 'handL', fangL.current.matrix).multiply(GRIP_BLADE).multiply(tmp.m.makeScale(grow, grow, grow))
    clawR.current.visible = clawL.current.visible = alive && W === 'claw'
    if (W === 'claw') {
      ctlAttach(a, ctl, 'handR', clawR.current.matrix).multiply(GRIP_CLAW)
      ctlAttach(a, ctl, 'handL', clawL.current.matrix).multiply(GRIP_CLAW)
    }
    whip.current.visible = alive && W === 'whip'
    if (whip.current.visible) {
      ctlAttach(a, ctl, 'handR', tmp.m)
      tmp.v.setFromMatrixPosition(tmp.m)
      writeWhip(whip.current, tmp.v.x, tmp.v.y, tmp.v.z, p, p.atkActive ? WEAPONS.whip.combo[p.atkStep] : null, t)
    }
    spikes.current.visible = p.evolve >= 2
    if (p.evolve >= 2) {
      ctlAttach(a, ctl, 'spine', spikes.current.matrix).multiply(GRIP_SPIKES)
      if (p.evolve >= 3) spikes.current.matrix.multiply(tmp.m.makeScale(1.4, 1.4, 1.4))
    }

    // 红光：随血量与心跳
    const pulse = 1 + 0.4 * Math.max(0, Math.sin(t * 7.5)) ** 8
    light.current.intensity = (2 + p.blood * 0.05) * pulse * p.size
    light.current.distance = 8 * p.size

    // ── 血触手（三阶进化前逐步长出），从背部伸出 ──
    const tm = tendrils.current
    let n = 0
    if (p.evolve >= 1 && !p.dead) {
      const count = p.evolve >= 3 ? 6 : p.evolve >= 2 ? 5 : 4
      for (let k = 0; k < count; k++) {
        const side = k % 2 === 0 ? 1 : -1
        const ang = side * (0.35 + Math.floor(k / 2) * 0.35)
        for (let j = 0; j < 7; j++) {
          const f = j / 6
          const wave = Math.sin(t * 4 + k * 1.7 - j * 0.7) * (0.15 + f * 0.5)
          tmp.v.set(
            Math.sin(ang) * (0.25 + f * 1.1) + wave * 0.6,
            1.45 + f * 0.9 + Math.sin(t * 3 + k + j * 0.5) * 0.15 * f - f * f * 0.6,
            -0.35 - f * 1.0 - Math.abs(wave) * 0.2,
          )
          const r = 0.12 * (1 - f * 0.75)
          tmp.m.compose(tmp.v, tmp.q.identity(), tmp.s.set(r, r, r))
          tm.setMatrixAt(n++, tmp.m)
        }
      }
    }
    tm.count = n
    tm.instanceMatrix.needsUpdate = true
  }, -1)

  const clawSet = (ref: RefObject<THREE.Group>) => (
    <group ref={ref} matrixAutoUpdate={false}>
      {[-0.05, 0, 0.05].map((x, i) => (
        <mesh key={i} material={liquid} position={[x, -0.2, 0.03]} rotation={[Math.PI + 0.2, 0, x * 2]} castShadow><coneGeometry args={[0.03, 0.46, 5]} /></mesh>
      ))}
    </group>
  )

  return (
    <group ref={root}>
      <pointLight ref={light} color="#ff1a1a" intensity={8} distance={8} decay={1.6} position={[0, 3.2, 1.0]} />
      <instancedMesh ref={meshRef} args={[R.geometry, R.material, 1]} customDepthMaterial={R.depth} frustumCulled={false} castShadow receiveShadow />
      {RIGHT_PROPS.concat('cannon').map((id) => (
        <group key={id} ref={(g) => { if (g) props.current[id] = g }} matrixAutoUpdate={false} visible={false}>
          <PropMeshes id={id} G={G} liquid={liquid} bone={bone} glow={glow} shadow />
        </group>
      ))}
      <group ref={fangL} matrixAutoUpdate={false} visible={false}>
        <PropMeshes id="fangs" G={G} liquid={liquid} bone={bone} glow={glow} shadow />
      </group>
      <instancedMesh ref={whip} args={[segGeo, liquid, WHIP_SEGS]} frustumCulled={false} castShadow visible={false} />
      {clawSet(clawR)}
      {clawSet(clawL)}
      <group ref={spikes} matrixAutoUpdate={false}>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} material={liquid} position={[0, 0.3 - i * 0.18, -0.26]} rotation={[-1.9 + i * 0.12, 0, 0]}>
            <coneGeometry args={[0.07, 0.55 - i * 0.06, 6]} />
          </mesh>
        ))}
        <mesh material={liquid} position={[-0.42, 0.3, -0.05]} rotation={[-0.4, 0, 0.9]}><coneGeometry args={[0.08, 0.6, 6]} /></mesh>
        <mesh material={liquid} position={[0.42, 0.3, -0.05]} rotation={[-0.4, 0, -0.9]}><coneGeometry args={[0.08, 0.6, 6]} /></mesh>
      </group>
      <instancedMesh ref={tendrils} args={[tendrilGeo, liquid, 42]} frustumCulled={false} />
    </group>
  )
}
