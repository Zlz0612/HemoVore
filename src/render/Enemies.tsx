// 敌人（写实版）：Mixamo 角色 + 烘焙动画纹理，GPU 实例化蒙皮
// 士兵模型：治安队员 / 枪手 / 自爆兵 / 重装处刑者（靠配色、缩放和装备区分）；猎杀者：Vanguard 重甲模型
import { use, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world, type Corpse, type Enemy } from '../game/world'
import { AnimCtl, ctlAttach, findExtreme, loadChar, makeAnimGeometry, makeAnimMaterials, type CharAsset } from './anim/charAsset'

const CAP = 64 + 48
const _base = new THREE.Matrix4()
const _att = new THREE.Matrix4()
const _out = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _c = new THREE.Color()

type EType = Enemy['type']
// 每种敌人的服装色调（乘在贴图上）
const TINT: Record<EType, [number, number, number]> = {
  thug: [0.72, 0.8, 1.0],
  gunner: [0.92, 0.9, 0.72],
  bomber: [1.0, 0.72, 0.5],
  brute: [0.5, 0.52, 0.58],
  hunter: [1, 1, 1],
}
const BLOODY = new THREE.Color(0.42, 0.1, 0.09)

interface St { ctl: AnimCtl; state: string; entryT: number; age: number; seen: number; hit: string; die: string }
let frameNo = 0

/** 各攻击片段的出手时间（秒），按手部骨骼极值自动推算 */
function hitTimes(a: CharAsset) {
  const h: Record<string, number> = {}
  if (a.clips.punch) h.punch = findExtreme(a, 'punch', 'handR', 2, 1, 0, 0.45)
  if (a.clips.smash) h.smash = findExtreme(a, 'smash', 'handR', 1, -1, 0.2, 0.8)
  if (a.clips.throw) h.throw = findExtreme(a, 'throw', 'handR', 2, 1, 0.2, 0.9)
  return h
}

function pick(a: CharAsset, ...keys: string[]) {
  for (const k of keys) if (a.clips[k]) return k
  return Object.keys(a.clips)[0]
}

function drive(e: Enemy, st: St, a: CharAsset, H: Record<string, number>, dt: number) {
  const ctl = st.ctl
  if (e.state !== st.state) { st.state = e.state; st.entryT = Math.max(e.t, 0.05); st.age = 0 } else st.age += dt
  const prog = Math.min(1, Math.max(0, 1 - e.t / st.entryT))
  const ranged = e.type === 'gunner'
  const set = (key: string, time: number, fade = 0.12) => { ctl.play(key, time, fade); ctl.time = time }

  switch (e.state) {
    case 'windup': {
      const key = e.type === 'brute' ? 'smash' : e.type === 'thug' ? 'punch' : e.type === 'hunter' ? 'throw' : ''
      if (key && a.clips[key]) {
        const hit = H[key] ?? a.clips[key].dur * 0.4
        const W = Math.min(hit, e.type === 'brute' ? 0.9 : 0.5)
        set(key, hit - (1 - prog) * W, 0.1)
      } else set(pick(a, 'fire', 'idle'), 0.02, 0.1) // 枪手：举枪瞄准
      return
    }
    case 'recover': {
      // 出手之后：把攻击片段自然播完；枪手播放后坐力
      const k = ctl.key
      if ((k === 'punch' || k === 'smash' || k === 'throw') && st.age < 0.9) { ctl.advance(dt, 1.2); return }
      if (ranged && st.age < 0.3) { ctl.play(pick(a, 'fire'), 0.05, 0.05); ctl.advance(dt); return }
      break
    }
    case 'chargeWind': set(pick(a, 'smash', 'idle'), 0.05 + prog * 0.15, 0.2); return
    case 'charge': ctl.play(pick(a, 'sprint', 'run')); ctl.advance(dt, 1.5); return
    case 'stagger': if (ctl.play(pick(a, 'hit'), 0.1, 0.06)) ctl.time = 0.1; ctl.advance(dt, 1.8); return
    case 'stun': ctl.play(pick(a, 'stun', 'dizzy'), 0, 0.2); ctl.advance(dt); return
    case 'grabbed': ctl.play(pick(a, 'fall'), 0, 0.1); ctl.advance(dt, 2.2); return
    case 'drop': ctl.play(pick(a, 'fall'), 0.5, 0.1); ctl.advance(dt, 1.4); return
    case 'dodge': if (ctl.play(e.strafe > 0 ? pick(a, 'dodgeR') : pick(a, 'dodgeL'), 0.05, 0.06)) ctl.time = 0.05; ctl.advance(dt, 1.7); return
    case 'lungeWind': set(pick(a, 'punch', 'idle'), 0.02, 0.15); return
    case 'lunge': ctl.play(pick(a, 'sprint', 'run'), 0, 0.08); ctl.advance(dt, 1.6); return
    case 'fuse': ctl.play(pick(a, 'dizzy', 'stun'), 0, 0.15); ctl.advance(dt, 2.6); return
    case 'shoot': ctl.play(pick(a, 'fire'), 0, 0.08); ctl.advance(dt); return
  }
  // 移动：按速度选片段、调播放速率；后退时倒放
  const mv = e.moveSpd
  if (mv < 0.35) { ctl.play(pick(a, 'idle', 'run'), 0, 0.25); ctl.advance(dt, a.clips.idle ? 1 : 0.2); return }
  const fwd = (Math.sin(e.yaw) * e.vx + Math.cos(e.yaw) * e.vz) / mv
  const sprint = mv > 5.6 && a.clips.sprint
  const key = ranged ? pick(a, 'rifleRun', 'run') : sprint ? 'sprint' : 'run'
  ctl.play(key, ctl.time, 0.2)
  const natural = key === 'sprint' ? 6.2 : 3.9
  ctl.advance(dt, Math.min(1.8, Math.max(0.55, mv / natural)) * (fwd < -0.35 ? -1 : 1))
}

// ───────── 装备（程序化，挂在骨骼上） ─────────
function mergedGeo(parts: [THREE.BufferGeometry, [number, number, number], [number, number, number]?][]) {
  const geos = parts.map(([g, p, r]) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(r ?? [0, 0, 0])))
    m.setPosition(...p)
    return g.toNonIndexed().applyMatrix4(m)
  })
  const n = geos.reduce((s, g) => s + g.attributes.position.count, 0)
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3)
  let o = 0
  for (const g of geos) { pos.set(g.attributes.position.array as Float32Array, o * 3); nrm.set(g.attributes.normal.array as Float32Array, o * 3); o += g.attributes.position.count }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  return out
}
// 约定：道具局部坐标里 +Y 沿手指方向，+Z 为手背→掌心外侧（握持方向在下方 PROP_GRIP 里校正）
const PROPS = {
  rifle: () => mergedGeo([
    [new THREE.BoxGeometry(0.06, 0.13, 0.42), [0, 0, 0.12]],
    [new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8), [0, 0.03, 0.5], [Math.PI / 2, 0, 0]],
    [new THREE.BoxGeometry(0.05, 0.16, 0.06), [0, -0.12, 0.16], [0.25, 0, 0]],
    [new THREE.BoxGeometry(0.05, 0.11, 0.22), [0, -0.02, -0.2]],
    [new THREE.BoxGeometry(0.035, 0.05, 0.16), [0, 0.09, 0.12]],
  ]),
  baton: () => mergedGeo([[new THREE.CylinderGeometry(0.022, 0.026, 0.62, 8), [0, 0, 0.22], [Math.PI / 2, 0, 0]]]),
  hammer: () => mergedGeo([
    [new THREE.CylinderGeometry(0.03, 0.035, 1.2, 8), [0, 0, 0.3], [Math.PI / 2, 0, 0]],
    [new THREE.BoxGeometry(0.2, 0.22, 0.42), [0, 0, 0.86], [0, Math.PI / 2, 0]],
  ]),
  vest: () => mergedGeo([
    [new THREE.BoxGeometry(0.4, 0.34, 0.08), [0, 0, 0.16]],
    [new THREE.CylinderGeometry(0.035, 0.035, 0.26, 8), [-0.12, 0, 0.22]],
    [new THREE.CylinderGeometry(0.035, 0.035, 0.26, 8), [0, 0, 0.22]],
    [new THREE.CylinderGeometry(0.035, 0.035, 0.26, 8), [0.12, 0, 0.22]],
  ]),
}
type PropKey = keyof typeof PROPS
// 握持校正：把道具 +Z（枪口方向）转到手掌朝前的方向
const PROP_GRIP: Record<PropKey, THREE.Matrix4> = {
  rifle: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).setPosition(0, 0.08, 0.03),
  baton: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).setPosition(0, 0.08, 0.02),
  hammer: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).setPosition(0, 0.08, 0.02),
  vest: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 0, 0)),
}
const PROP_OF: Partial<Record<EType, [PropKey, string]>> = {
  gunner: ['rifle', 'handR'], thug: ['baton', 'handR'], brute: ['hammer', 'handR'], bomber: ['vest', 'spine'],
}

function useCrowd(a: CharAsset) {
  return useMemo(() => {
    const { geometry, poseA, poseB } = makeAnimGeometry(a, CAP)
    const { material, depth } = makeAnimMaterials(a, { roughness: 0.8 })
    return { geometry, poseA, poseB, material, depth, H: hitTimes(a) }
  }, [a])
}

export function Enemies() {
  const soldier = use(loadChar('soldier'))
  const hunter = use(loadChar('hunter'))
  const S = useCrowd(soldier)
  const Hn = useCrowd(hunter)
  const sRef = useRef<THREE.InstancedMesh>(null!)
  const hRef = useRef<THREE.InstancedMesh>(null!)
  const propRefs = useRef<Partial<Record<PropKey, THREE.InstancedMesh>>>({})
  const propGeos = useMemo(() => Object.fromEntries((Object.keys(PROPS) as PropKey[]).map((k) => [k, PROPS[k]()])) as Record<PropKey, THREE.BufferGeometry>, [])
  const propMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.7 }), [])
  const states = useMemo(() => new WeakMap<object, St>(), [])

  useFrame((_, rdt) => {
    frameNo++
    const dt = Math.min(rdt, 0.1) * (world.hitstop > 0 ? 0.05 : 1) * (world.slowT > 0 ? 0.35 : 1)
    const sm = sRef.current, hm = hRef.current
    let ns = 0, nh = 0
    const pc: Record<PropKey, number> = { rifle: 0, baton: 0, hammer: 0, vest: 0 }
    const t = world.time

    const stOf = (o: object, dieSeed: number) => {
      let st = states.get(o)
      if (!st || st.seen !== frameNo - 1) {
        // 新出现（对象池复用）→ 重置动画
        const dies = ['die3', 'die3', 'die1', 'die2']
        st = st ?? { ctl: new AnimCtl(), state: '', entryT: 1, age: 0, seen: 0, hit: '', die: '' }
        st.ctl.reset(); st.state = ''; st.die = dies[dieSeed % dies.length]
        states.set(o, st)
      }
      st.seen = frameNo
      return st
    }

    const emit = (type: EType, st: St, flash: number, dead: boolean, scale: number) => {
      const isH = type === 'hunter'
      const a = isH ? hunter : soldier
      const C = isH ? Hn : S
      const m = isH ? hm : sm
      const i = isH ? nh++ : ns++
      m.setMatrixAt(i, _base)
      const [r, g, b] = TINT[type]
      _c.setRGB(r, g, b)
      if (dead) _c.lerp(BLOODY, 0.5)
      m.setColorAt(i, _c)
      st.ctl.write(a, i, C.poseA, C.poseB, flash > 0 ? 1 : 0)
      // 装备
      const pr = PROP_OF[type]
      if (pr && !(dead && pr[0] !== 'vest')) {
        const [pk, bone] = pr
        ctlAttach(a, st.ctl, bone, _att)
        _out.multiplyMatrices(_base, _att).multiply(PROP_GRIP[pk])
        const pm = propRefs.current[pk]!
        const j = pc[pk]++
        pm.setMatrixAt(j, _out)
        if (pk === 'vest') {
          const blink = Math.sin(t * (st.state === 'fuse' ? 30 : 5)) > 0.6 ? 1 : 0
          pm.setColorAt(j, _c.setRGB(0.5 + blink * 4, 0.12 + blink * 0.3, 0.05))
        } else pm.setColorAt(j, _c.setRGB(0.09, 0.09, 0.1))
      }
      void scale
    }

    for (const e of world.enemies) {
      if (!e.active || ns + nh >= CAP) continue
      const isH = e.type === 'hunter'
      const st = stOf(e, e.id)
      drive(e, st, isH ? hunter : soldier, isH ? Hn.H : S.H, dt)
      const s = e.def.scale
      _e.set(0, e.yaw, 0)
      _q.setFromEuler(_e)
      _base.compose(_p.set(e.x, e.y, e.z), _q, _s.set(s, s, s))
      emit(e.type, st, e.flash, false, s)
    }
    for (const c of world.corpses as Corpse[]) {
      if (!c.active || ns + nh >= CAP) continue
      const a = c.type === 'hunter' ? hunter : soldier
      const st = stOf(c, Math.floor(c.x * 7.3 + c.z * 3.1) & 7)
      const die = a.clips[st.die] ? st.die : 'die1'
      st.ctl.play(die, 0, 0.08)
      st.ctl.time = Math.min(c.t * 1.25, a.clips[die].dur - 0.01)
      st.ctl.advance(dt, 0)
      const s = c.scale
      _e.set(0, c.yaw, 0)
      _q.setFromEuler(_e)
      _base.compose(_p.set(c.x, c.y, c.z), _q, _s.set(s, s, s))
      emit(c.type, st, 0, true, s)
    }

    for (const [m, n, C] of [[sm, ns, S], [hm, nh, Hn]] as const) {
      m.count = n
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
      for (const at of [C.poseA, C.poseB]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true }
    }
    for (const k of Object.keys(pc) as PropKey[]) {
      const pm = propRefs.current[k]!
      pm.count = pc[k]
      pm.instanceMatrix.needsUpdate = true
      if (pm.instanceColor) pm.instanceColor.needsUpdate = true
    }
  }, -1)

  return (
    <>
      <instancedMesh ref={sRef} args={[S.geometry, S.material, CAP]} customDepthMaterial={S.depth} frustumCulled={false} castShadow receiveShadow />
      <instancedMesh ref={hRef} args={[Hn.geometry, Hn.material, CAP]} customDepthMaterial={Hn.depth} frustumCulled={false} castShadow receiveShadow />
      {(Object.keys(PROPS) as PropKey[]).map((k) => (
        <instancedMesh key={k} ref={(m) => { if (m) propRefs.current[k] = m }} args={[propGeos[k], propMat, CAP]} frustumCulled={false} castShadow />
      ))}
    </>
  )
}
