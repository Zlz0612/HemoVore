// 主角：程序化血肉怪物。骨骼用 group 层级 + 程序动画，无需外部模型
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { WEAPONS, type AnimKey, type WeaponId } from '../../game/weapons'
import { world } from '../../game/world'
import { PropMeshes, RIGHT_PROPS, WHIP_SEGS, useWeaponGeos, writeWhip } from '../weaponMeshes'
import { angleDiff, damp, dampAngle, lerp, TAU } from '../../game/math'
import { makeBloodLiquid, shared } from '../materials'

type V3 = [number, number, number]
interface Key { R: V3; L: V3; tw: number; cr: number; pitch: number }
interface Anim { wind: Key; hit: Key; end: Key; spin?: boolean }

const REST_R: V3 = [0, 0, -0.18], REST_L: V3 = [0, 0, 0.18]
const K = (R: V3, L: V3, tw = 0, cr = 0, pitch = 0): Key => ({ R, L, tw, cr, pitch })
const ANIMS: Record<AnimKey, Anim> = {
  swipeR: { wind: K([0.4, 0, -1.4], [0.2, 0, 0.3], -0.55), hit: K([-1.45, 0, 0.55], [0.3, 0, 0.3], 0.45, 0.05, 0.15), end: K([-1.0, 0, 0.8], [0.2, 0, 0.3], 0.3) },
  swipeL: { wind: K([0.2, 0, -0.3], [0.4, 0, 1.4], 0.55), hit: K([0.3, 0, -0.3], [-1.45, 0, -0.55], -0.45, 0.05, 0.15), end: K([0.2, 0, -0.3], [-1.0, 0, -0.8], -0.3) },
  slam: { wind: K([-2.9, 0, -0.35], [-2.9, 0, 0.35], 0, -0.1, -0.25), hit: K([-0.6, 0, -0.25], [-0.6, 0, 0.25], 0, 0.42, 0.45), end: K([-0.5, 0, -0.3], [-0.5, 0, 0.3], 0, 0.3, 0.3) },
  bigR: { wind: K([0.35, 0, -1.6], [0.2, 0, 0.4], -0.85), hit: K([-1.5, 0, 0.95], [0.4, 0, 0.4], 0.65, 0.12, 0.2), end: K([-1.1, 0, 1.1], [0.3, 0, 0.3], 0.5, 0.05) },
  bigL: { wind: K([-1.35, 0, 1.1], [0.3, 0, 0.4], 0.75), hit: K([-1.2, 0, -1.4], [0.3, 0, 0.4], -0.7, 0.12, 0.2), end: K([-0.8, 0, -1.5], [0.2, 0, 0.3], -0.5, 0.05) },
  spin: { wind: K([-0.3, 0, -1.5], [-0.2, 0, 1.2], 0, 0.15), hit: K([-0.2, 0, -1.55], [-0.2, 0, 1.3], 0, 0.25, 0.1), end: K([-0.3, 0, -1.4], [-0.2, 0, 1.0], 0, 0.1), spin: true },
  thrust: { wind: K([0.7, 0, -0.25], [0.2, 0, 0.3], -0.35, 0.1), hit: K([-1.55, 0, 0.05], [0.3, 0, 0.3], 0.3, 0.05, 0.25), end: K([-1.3, 0, 0.05], [0.2, 0, 0.3], 0.2) },
  shoot: { wind: K([-1.3, 0, 0.08], [0.2, 0, 0.3], 0.1), hit: K([-1.6, 0, 0.04], [0.2, 0, 0.3], 0.12, 0, -0.08), end: K([-1.45, 0, 0.06], [0.2, 0, 0.3], 0.1) },
}

/** 腿的支点：离身体中心线、离地 */
const LEG_X = 0.2, LEG_Y = 0.86

const ease = (x: number) => 1 - Math.pow(1 - x, 3)

function makeFlesh() {
  const boost = { value: 1 }
  const m = new THREE.MeshStandardMaterial({ color: '#2c0d12', roughness: 0.38, metalness: 0.15, emissive: '#ff1022', emissiveIntensity: 1 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time
    sh.uniforms.uBoost = boost
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObjPos; uniform float uTime; uniform float uBoost;
        float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
          return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float vn = n3(vObjPos * 3.2 + vec3(0.0, -uTime * 0.5, 0.0));
        float vein = 1.0 - abs(vn * 2.0 - 1.0);
        vein = pow(vein, 14.0) * 1.3 + 0.04;
        totalEmissiveRadiance *= vein * uBoost;`)
  }
  return { m, boost }
}

export function Player() {
  const root = useRef<THREE.Group>(null!)
  const body = useRef<THREE.Group>(null!)
  const head = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const armL = useRef<THREE.Group>(null!)
  const legR = useRef<THREE.Group>(null!)
  const legL = useRef<THREE.Group>(null!)
  const props = useRef<Partial<Record<WeaponId, THREE.Group>>>({})
  const fangL = useRef<THREE.Group>(null!)
  const clawsL = useRef<THREE.Group>(null!)
  const handMark = useRef<THREE.Object3D>(null!)
  const whip = useRef<THREE.InstancedMesh>(null!)
  const clawsR = useRef<THREE.Group>(null!)
  const spikes = useRef<THREE.Group>(null!)
  const tendrils = useRef<THREE.InstancedMesh>(null!)
  const light = useRef<THREE.PointLight>(null!)
  const st = useRef({ twist: 0, crouch: 0, pitch: 0, aR: [...REST_R] as V3, aL: [...REST_L] as V3, vis: 1 })

  const flesh = useMemo(() => makeFlesh(), [])
  const liquid = useMemo(() => makeBloodLiquid(2.2), [])
  const eyeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.2), toneMapped: false }), [])
  const G = useWeaponGeos()
  const bone = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e0d0b8', roughness: 0.5, emissive: '#200808' }), [])
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.3), toneMapped: false }), [])
  const segGeo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 6), [])
  const tendrilGeo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), [])
  const _m = useMemo(() => new THREE.Matrix4(), [])
  const _v = useMemo(() => new THREE.Vector3(), [])
  const _q = useMemo(() => new THREE.Quaternion(), [])
  const _s = useMemo(() => new THREE.Vector3(), [])

  useFrame((_, rdt) => {
    const p = world.player
    const dt = Math.min(rdt, 1 / 20)
    const s = st.current
    const t = world.time
    root.current.position.set(p.x, 0, p.z)
    root.current.rotation.y = p.face
    s.vis = damp(s.vis, p.dead ? 0 : 1, 8, dt)
    root.current.scale.setScalar(p.size * s.vis + 0.0001)
    root.current.visible = s.vis > 0.02

    // ── 目标姿态 ──
    let tR: V3 = [...REST_R] as V3, tL: V3 = [...REST_L] as V3
    let tw = 0, cr = 0, pitch = 0
    const walkAmp = Math.max(Math.min(1, p.moveSpd / 6), p.stepAmp)
    const w = Math.sin(p.walk * 1.6) * p.gait
    tR[0] = w * 0.55 * walkAmp; tL[0] = -w * 0.55 * walkAmp
    pitch = 0.12 * walkAmp * p.gait
    let lungL = -w * 0.8 * walkAmp, lungR = w * 0.8 * walkAmp
    let spinYaw = 0

    if (p.atkActive) {
      const def = WEAPONS[p.weapon].combo[p.atkStep]
      const a = ANIMS[def.anim]
      const tt = p.atkT
      let from: Key, to: Key, k: number
      if (tt < def.hitAt) {
        const u = tt / def.hitAt
        if (u < 0.45) { from = K(REST_R, REST_L); to = a.wind; k = ease(u / 0.45) }
        else { from = a.wind; to = a.hit; k = Math.pow((u - 0.45) / 0.55, 0.6) }
      } else { from = a.hit; to = a.end; k = ease(Math.min(1, (tt - def.hitAt) / (def.dur - def.hitAt))) }
      for (let i = 0; i < 3; i++) { tR[i] = lerp(from.R[i], to.R[i], k); tL[i] = lerp(from.L[i], to.L[i], k) }
      tw = lerp(from.tw, to.tw, k); cr = lerp(from.cr, to.cr, k); pitch = lerp(from.pitch, to.pitch, k)
      if (a.spin) spinYaw = -TAU * ease(Math.min(1, tt / def.dur))
      lungL = 0.5; lungR = -0.4
    }
    if (p.devourT >= 0) {
      tR = [-1.5, 0, 0.35]; tL = [-1.5, 0, -0.35]; pitch = 0.25; cr = 0.1
      const f = Math.sin(t * 40) * 0.08
      tR[0] += f; tL[0] -= f
    }
    if (p.novaT >= 0) { cr = 0.5; tR = [0.3, 0, -1.2]; tL = [0.3, 0, 1.2]; pitch = 0.3 }
    if (p.dashT > 0) { pitch = 0.6; tR = [1.0, 0, -0.3]; tL = [1.0, 0, 0.3] }
    if (p.hurtT > 0) pitch -= 0.25

    const L = 28
    for (let i = 0; i < 3; i++) { s.aR[i] = damp(s.aR[i], tR[i], L, dt); s.aL[i] = damp(s.aL[i], tL[i], L, dt) }
    s.twist = p.atkActive && ANIMS[WEAPONS[p.weapon].combo[p.atkStep].anim].spin ? tw + spinYaw : dampAngle(s.twist, tw, L, dt)
    s.crouch = damp(s.crouch, cr, 18, dt)
    s.pitch = damp(s.pitch, pitch, 14, dt)

    const breathe = Math.sin(t * 2.4) * 0.02
    body.current.rotation.set(s.pitch, s.twist, p.lean)
    body.current.position.x = Math.sin(p.lean) * LEG_Y // 从胯部侧倾，不和腿错开
    body.current.position.y = -s.crouch * 0.5 + breathe + Math.abs(Math.sin(p.walk * 1.6)) * 0.06 * walkAmp
    armR.current.rotation.set(s.aR[0], s.aR[1], s.aR[2])
    armL.current.rotation.set(s.aL[0], s.aL[1], s.aL[2])
    // 腿跟着移动方向，和上身分开转；腿的支点在身体两侧，位置也要绕身体中心转
    const hip = angleDiff(p.face, p.hip), hc = Math.cos(hip), hs = Math.sin(hip)
    legR.current.rotation.order = legL.current.rotation.order = 'YXZ'
    legR.current.rotation.y = legL.current.rotation.y = hip
    legR.current.position.x = -LEG_X * hc; legR.current.position.z = LEG_X * hs
    legL.current.position.x = LEG_X * hc; legL.current.position.z = -LEG_X * hs
    legR.current.rotation.x = damp(legR.current.rotation.x, lungR, 20, dt)
    legL.current.rotation.x = damp(legL.current.rotation.x, lungL, 20, dt)
    head.current.rotation.x = p.devourT >= 0 ? 0.4 : -s.pitch * 0.4

    // 武器
    const Wp = p.weapon
    const grow = (1 + (world.owned.claw ?? 0) * 0.05) * (p.formT > 0 ? 1 - p.formT * 3 : 1)
    for (const id of RIGHT_PROPS.concat('cannon')) {
      const g = props.current[id]
      if (!g) continue
      g.visible = Wp === id && !(id === 'scythe' && p.boomerangOut)
      g.scale.setScalar(id === 'blade' ? grow : 0.6 * grow)
    }
    fangL.current.visible = Wp === 'fangs'
    fangL.current.scale.setScalar(0.6 * grow)
    clawsR.current.visible = clawsL.current.visible = Wp === 'claw'
    whip.current.visible = Wp === 'whip' && !p.dead
    if (whip.current.visible) {
      handMark.current.getWorldPosition(_v)
      root.current.updateMatrixWorld()
      root.current.worldToLocal(_v)
      writeWhip(whip.current, _v.x, _v.y, _v.z, p, p.atkActive ? WEAPONS.whip.combo[p.atkStep] : null, t)
    }
    const pulse = 1 + 0.4 * Math.max(0, Math.sin(t * 7.5)) ** 8

    // 进化：骨刺 + 血触
    spikes.current.visible = p.evolve >= 2
    spikes.current.scale.setScalar(p.evolve >= 3 ? 1.4 : 1)

    // 血肉发光：随血量与心跳
    flesh.boost.value = (0.35 + (p.blood / 100) * 1.4) * pulse + (p.hurtT > 0 ? 4 : 0) + (p.devourT >= 0 ? 2 : 0)
    light.current.intensity = (5 + p.blood * 0.14) * pulse * p.size
    light.current.distance = 9 * p.size

    // 血触手：链式球体，正弦摆动
    const tm = tendrils.current
    let n = 0
    if (p.evolve >= 1) {
      const count = p.evolve >= 3 ? 6 : p.evolve >= 2 ? 5 : 4
      for (let k = 0; k < count; k++) {
        const side = k % 2 === 0 ? 1 : -1
        const ang = side * (0.35 + Math.floor(k / 2) * 0.35)
        for (let j = 0; j < 7; j++) {
          const f = j / 6
          const wave = Math.sin(t * 4 + k * 1.7 - j * 0.7) * (0.15 + f * 0.5)
          _v.set(
            Math.sin(ang) * (0.25 + f * 1.1) + wave * 0.6,
            1.45 + f * 0.9 + Math.sin(t * 3 + k + j * 0.5) * 0.15 * f - f * f * 0.6,
            -0.25 - f * 1.0 - Math.abs(wave) * 0.2,
          )
          const r = 0.12 * (1 - f * 0.75)
          _m.compose(_v, _q.identity(), _s.set(r, r, r))
          tm.setMatrixAt(n++, _m)
        }
      }
    }
    tm.count = n
    tm.instanceMatrix.needsUpdate = true
  }, -1)

  return (
    <group ref={root}>
      <pointLight ref={light} color="#ff1a1a" intensity={10} distance={9} decay={1.6} position={[0, 3.4, 0.8]} />
      <group ref={body}>
        {/* 躯干 */}
        <mesh material={flesh.m} position={[0, 1.22, 0]} scale={[1, 1, 0.8]}>
          <capsuleGeometry args={[0.36, 0.5, 6, 14]} />
        </mesh>
        <mesh material={flesh.m} position={[0, 0.88, 0]} scale={[1, 0.7, 0.85]}>
          <sphereGeometry args={[0.3, 14, 10]} />
        </mesh>
        {/* 肩部肌肉 */}
        <mesh material={flesh.m} position={[-0.38, 1.52, 0]}><sphereGeometry args={[0.2, 12, 10]} /></mesh>
        <mesh material={flesh.m} position={[0.38, 1.52, 0]}><sphereGeometry args={[0.2, 12, 10]} /></mesh>
        {/* 头 + 兜帽状头冠 */}
        <group ref={head} position={[0, 1.82, 0.04]}>
          <mesh material={flesh.m} scale={[1, 1.1, 1.05]}><sphereGeometry args={[0.22, 16, 12]} /></mesh>
          <mesh material={flesh.m} position={[0, 0.08, -0.08]} rotation={[-0.9, 0, 0]}><coneGeometry args={[0.24, 0.6, 10]} /></mesh>
          <mesh material={eyeMat} position={[-0.08, 0.02, 0.19]}><sphereGeometry args={[0.032, 8, 6]} /></mesh>
          <mesh material={eyeMat} position={[0.08, 0.02, 0.19]}><sphereGeometry args={[0.032, 8, 6]} /></mesh>
          {/* 下颚裂口 */}
          <mesh material={eyeMat} position={[0, -0.1, 0.18]} scale={[1, 0.25, 0.4]}><sphereGeometry args={[0.07, 8, 6]} /></mesh>
        </group>
        {/* 背部骨刺（三阶解锁） */}
        <group ref={spikes}>
          {[0, 1, 2, 3, 4].map((i) => (
            <mesh key={i} material={liquid} position={[0, 1.65 - i * 0.2, -0.28]} rotation={[-1.9 + i * 0.12, 0, 0]}>
              <coneGeometry args={[0.07, 0.55 - i * 0.06, 6]} />
            </mesh>
          ))}
          <mesh material={liquid} position={[-0.45, 1.65, -0.05]} rotation={[-0.4, 0, 0.9]}><coneGeometry args={[0.08, 0.6, 6]} /></mesh>
          <mesh material={liquid} position={[0.45, 1.65, -0.05]} rotation={[-0.4, 0, -0.9]}><coneGeometry args={[0.08, 0.6, 6]} /></mesh>
        </group>
        {/* 右臂（真实右侧 = -X） */}
        <group ref={armR} position={[-0.46, 1.5, 0]}>
          <mesh material={flesh.m} position={[0, -0.32, 0]}><capsuleGeometry args={[0.13, 0.42, 4, 10]} /></mesh>
          <mesh material={flesh.m} position={[0, -0.72, 0]}><capsuleGeometry args={[0.11, 0.3, 4, 10]} /></mesh>
          <group ref={clawsR} position={[0, -0.92, 0]}>
            {[-0.07, 0, 0.07].map((x, i) => (
              <mesh key={i} material={liquid} position={[x, -0.22, 0.05]} rotation={[Math.PI + 0.25, 0, x * 2]}><coneGeometry args={[0.035, 0.5, 5]} /></mesh>
            ))}
          </group>
          <group position={[0, -0.82, 0]}>
            {RIGHT_PROPS.concat('cannon').map((id) => (
              <group key={id} ref={(g) => { if (g) props.current[id] = g }} visible={false}>
                <PropMeshes id={id} G={G} liquid={liquid} bone={bone} glow={glow} />
              </group>
            ))}
            <object3D ref={handMark} />
          </group>
        </group>
        {/* 左臂 */}
        <group ref={armL} position={[0.46, 1.5, 0]}>
          <mesh material={flesh.m} position={[0, -0.32, 0]}><capsuleGeometry args={[0.13, 0.42, 4, 10]} /></mesh>
          <mesh material={flesh.m} position={[0, -0.72, 0]}><capsuleGeometry args={[0.11, 0.3, 4, 10]} /></mesh>
          <group ref={fangL} position={[0, -0.82, 0]} visible={false}>
            <PropMeshes id="fangs" G={G} liquid={liquid} bone={bone} glow={glow} />
          </group>
          <group ref={clawsL} position={[0, -0.92, 0]}>
            {[-0.07, 0, 0.07].map((x, i) => (
              <mesh key={i} material={liquid} position={[x, -0.22, 0.05]} rotation={[Math.PI + 0.25, 0, x * 2]}><coneGeometry args={[0.035, 0.5, 5]} /></mesh>
            ))}
          </group>
        </group>
        <instancedMesh ref={tendrils} args={[tendrilGeo, liquid, 42]} frustumCulled={false} />
      </group>
      <instancedMesh ref={whip} args={[segGeo, liquid, WHIP_SEGS]} frustumCulled={false} visible={false} />
      {/* 腿 */}
      <group ref={legR} position={[-LEG_X, LEG_Y, 0]}>
        <mesh material={flesh.m} position={[0, -0.4, 0]}><capsuleGeometry args={[0.14, 0.55, 4, 10]} /></mesh>
      </group>
      <group ref={legL} position={[LEG_X, LEG_Y, 0]}>
        <mesh material={flesh.m} position={[0, -0.4, 0]}><capsuleGeometry args={[0.14, 0.55, 4, 10]} /></mesh>
      </group>
    </group>
  )
}
