import { lazy, Suspense, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { slashes, spikes, waves } from '../game/fx'
import { world } from '../game/world'
import { TAU } from '../game/math'
import { THEME } from '../theme'
import { DANGER_ORDER, makeBlobMaterial, makeBloodLiquid, makeLineMaterial, makeRingMaterial, makeSlashMaterial, makeTelegraphMaterial } from './materials'

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const FX = THEME.colors.fx, PICKUP = THEME.colors.pickup
// 主题可以整组替换飞行物的外形；判定和轨迹都在 world.ts，换外形不影响玩法
const ProjectilesT = THEME.render.Projectiles ? lazy(THEME.render.Projectiles) : null
const UltimateT = THEME.render.Ultimate ? lazy(THEME.render.Ultimate) : null

const flatDisc = () => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)

function attr(geo: THREE.BufferGeometry, name: string, n: number, size: number) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size)
  a.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute(name, a)
  return a
}
function flush(mesh: THREE.InstancedMesh, n: number, attrs: THREE.InstancedBufferAttribute[]) {
  mesh.count = n
  mesh.instanceMatrix.needsUpdate = true
  for (const a of attrs) a.needsUpdate = true
}

function Slashes() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = slashes.length
  const { geo, aSlash, aColor } = useMemo(() => {
    const g = flatDisc()
    return { geo: g, aSlash: attr(g, 'aSlash', N, 4), aColor: attr(g, 'aColor', N, 3) }
  }, [N])
  const mat = useMemo(() => makeSlashMaterial(), [])
  useFrame(() => {
    let n = 0
    for (const s of slashes) {
      if (!s.active) continue
      _e.set(0, s.yaw, s.tilt, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(s.radius, 1, s.radius))
      ref.current.setMatrixAt(n, _m)
      aSlash.setXYZW(n, s.arc, s.t / s.dur, s.dir, s.width)
      aColor.setXYZ(n, s.r, s.g, s.b)
      n++
    }
    flush(ref.current, n, [aSlash, aColor])
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} renderOrder={7} />
}

/** 冲击波 + Boss 冲击环 + 精英光环 + 吸血范围 */
function Rings() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = 80
  const { geo, aRing, aColor } = useMemo(() => {
    const g = flatDisc()
    return { geo: g, aRing: attr(g, 'aRing', N, 4), aColor: attr(g, 'aColor', N, 3) }
  }, [])
  const mat = useMemo(() => makeRingMaterial(), [])
  useFrame(() => {
    let n = 0
    const put = (x: number, z: number, r: number, band: number, alpha: number, kind: number, cr: number, cg: number, cb: number, y = 0.08) => {
      if (n >= N || r <= 0.01) return
      _m.compose(_p.set(x, y, z), _q.identity(), _s.set(r, 1, r))
      ref.current.setMatrixAt(n, _m)
      aRing.setXYZW(n, band / r, alpha, kind, 0)
      aColor.setXYZ(n, cr, cg, cb)
      n++
    }
    for (const w of waves) {
      if (!w.active) continue
      const k = w.t / w.dur
      put(w.x, w.z, w.r, 0.5 * w.thick + w.r * 0.08, (1 - k) * (1 - k), 1, w.r0, w.g0, w.b0)
    }
    for (const w of world.dwaves) if (w.active) put(w.x, w.z, w.r, 0.9, 1, 0, ...FX.shockRing, 0.12)
    for (const e of world.enemies) {
      if (!e.active || !e.def.elite) continue
      const a = e.def.accent
      put(e.x, e.z, e.def.radius * 1.6 + 0.4, 0.35, 0.8 + 0.2 * Math.sin(world.time * 6), 1, a[0] * 0.6, a[1] * 0.6, a[2] * 0.6, 0.06)
    }
    const p = world.player
    // 吞噬目标提示圈
    if (world.devourHint !== -1 && p.devourT < 0 && !p.dead && world.phase === 'playing') {
      const pulse = 0.75 + 0.25 * Math.sin(world.time * 14)
      if (world.devourHint === -2) {
        const b = world.boss
        put(b.x, b.z, b.radius + 1.2, 0.5, pulse, 1, ...FX.devourHint, 0.1)
      } else {
        const e = world.enemies[world.devourHint]
        if (e.active) put(e.x, e.z, e.def.radius * e.def.scale + 0.55, 0.3, pulse, 1, ...FX.devourHint, 0.1)
      }
    }
    if (p.absorbing > 0) {
      const R = (2.8 + 1.3 * p.size) * (1 + (p.absorbMul - 1) * 0.6)
      put(p.x, p.z, R, 0.12, 0.16 + 0.06 * Math.sin(world.time * 12), 0, ...FX.absorb, 0.05)
    }
    flush(ref.current, n, [aRing, aColor])
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} renderOrder={4} />
}

function Telegraphs() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = world.hazards.length
  const { geo, aTel } = useMemo(() => {
    const g = flatDisc()
    return { geo: g, aTel: attr(g, 'aTel', N, 2) }
  }, [N])
  const mat = useMemo(() => makeTelegraphMaterial(), [])
  useFrame(() => {
    let n = 0
    for (const h of world.hazards) {
      if (!h.active) continue
      _m.compose(_p.set(h.x, 0.07, h.z), _q.identity(), _s.set(h.r, 1, h.r))
      ref.current.setMatrixAt(n, _m)
      aTel.setXY(n, Math.min(1, h.t / h.delay), h.color)
      n++
    }
    flush(ref.current, n, [aTel])
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} renderOrder={DANGER_ORDER} />
}

function Lines() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = world.lines.length
  const { geo, aProg } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5)
    return { geo: g, aProg: attr(g, 'aProg', N, 1) }
  }, [N])
  const mat = useMemo(() => { const m = makeLineMaterial(); m.side = THREE.DoubleSide; return m }, [])
  useFrame(() => {
    let n = 0
    for (const l of world.lines) {
      if (!l.active) continue
      _q.setFromAxisAngle(UP, l.yaw)
      _m.compose(_p.set(l.x, 0.09, l.z), _q, _s.set(l.width * 2, 1, l.len))
      ref.current.setMatrixAt(n, _m)
      aProg.setX(n, l.t / l.dur)
      n++
    }
    flush(ref.current, n, [aProg])
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} renderOrder={DANGER_ORDER} />
}

function Spikes() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = spikes.length
  const geo = useMemo(() => new THREE.ConeGeometry(0.22, 1, 5).translate(0, 0.5, 0), [])
  const mat = useMemo(() => makeBloodLiquid(1.4), [])
  useFrame(() => {
    let n = 0
    for (const s of spikes) {
      if (!s.active || s.t < 0 || (s.ult && UltimateT)) continue
      const k = s.t / s.dur
      const grow = k < 0.12 ? 1 - Math.pow(1 - k / 0.12, 3) : k > 0.6 ? Math.max(0, 1 - (k - 0.6) / 0.4) : 1
      _e.set(s.tx, 0, s.tz)
      _q.setFromEuler(_e)
      const h = s.h * grow
      _m.compose(_p.set(s.x, -0.1, s.z), _q, _s.set(0.6 + s.h * 0.35, h + 0.001, 0.6 + s.h * 0.35))
      ref.current.setMatrixAt(n++, _m)
    }
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />
}

function Bullets() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = world.bullets.length
  const geo = useMemo(() => new THREE.BoxGeometry(0.09, 0.09, 0.9), [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.2, 1.1), toneMapped: false }), [])
  useFrame(() => {
    let n = 0
    for (const b of world.bullets) {
      if (!b.active) continue
      _q.setFromAxisAngle(UP, Math.atan2(b.vx, b.vz))
      _m.compose(_p.set(b.x, b.y, b.z), _q, _s.set(1, 1, 1))
      ref.current.setMatrixAt(n++, _m)
    }
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />
}

function Spears() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = world.spears.length
  const geo = useMemo(() => new THREE.ConeGeometry(0.17, 2.6, 7).rotateX(Math.PI / 2), [])
  const mat = useMemo(() => makeBloodLiquid(3), [])
  useFrame(() => {
    let n = 0
    for (const s of world.spears) {
      if (!s.active || s.kind !== 0) continue
      _e.set(0, Math.atan2(s.dx, s.dz), world.time * 20, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(1, 1, 1))
      ref.current.setMatrixAt(n++, _m)
    }
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />
}

/** 血噬炮的血弹（拉长的发光血珠） + 回旋血镰 */
function Bolts() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const scy = useRef<THREE.InstancedMesh>(null!)
  const N = world.spears.length
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.22, 1), [])
  const mat = useMemo(() => makeBloodLiquid(5), [])
  const scyGeo = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(0, 0); s.absarc(0, 0, 1.5, 0, Math.PI * 1.25, false); s.absarc(0.35, 0.2, 1.05, Math.PI * 1.15, 0, true)
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 1, curveSegments: 16 })
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const scyMat = useMemo(() => makeBloodLiquid(3.5), [])
  useFrame(() => {
    let n = 0, m = 0
    for (const s of world.spears) {
      if (!s.active) continue
      if (s.kind === 1) {
        _q.setFromAxisAngle(UP, Math.atan2(s.dx, s.dz))
        _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(1, 1, 2.6))
        ref.current.setMatrixAt(n++, _m)
      } else if (s.kind === 2) {
        _q.setFromAxisAngle(UP, -world.time * 22)
        _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(1, 1, 1))
        scy.current.setMatrixAt(m++, _m)
      }
    }
    ref.current.count = n; ref.current.instanceMatrix.needsUpdate = true
    scy.current.count = m; scy.current.instanceMatrix.needsUpdate = true
  }, -1)
  return (
    <>
      <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />
      <instancedMesh ref={scy} args={[scyGeo, scyMat, 4]} frustumCulled={false} />
    </>
  )
}

/** 掉落的货币：旋转的圆片或晶石，由主题决定 */
function Coins() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = world.coins.length
  const geo = useMemo(() => PICKUP.shape === 'gem'
    ? new THREE.OctahedronGeometry(0.27).scale(0.72, 1.15, 0.72)
    : new THREE.CylinderGeometry(0.26, 0.26, 0.06, 14).rotateX(Math.PI / 2), [])
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: PICKUP.color, metalness: 1, roughness: 0.25, emissive: new THREE.Color(...PICKUP.emissive), emissiveIntensity: 1 }), [])
  useFrame(() => {
    let n = 0
    for (const c of world.coins) {
      if (!c.active) continue
      _q.setFromAxisAngle(UP, c.spin)
      const k = Math.min(1, c.t * 6)
      _m.compose(_p.set(c.x, c.y + 0.25 + Math.sin(c.spin * 0.7) * 0.05, c.z), _q, _s.set(k, k, k))
      ref.current.setMatrixAt(n++, _m)
    }
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} />
}

function Orbs() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.3, 2), [])
  const mat = useMemo(() => makeBloodLiquid(4), [])
  useFrame(() => {
    const p = world.player
    let n = 0
    if (p.orbs > 0 && !p.dead) {
      const R = 2.5 * (0.55 + 0.45 * p.size) + 0.4
      for (let k = 0; k < p.orbs; k++) {
        const a = world.time * 3.2 + (k / p.orbs) * TAU
        const s = 1 + 0.15 * Math.sin(world.time * 10 + k)
        _m.compose(_p.set(p.x + Math.cos(a) * R, 1.1 * p.size + Math.sin(world.time * 4 + k) * 0.2, p.z + Math.sin(a) * R), _q.identity(), _s.set(s, s, s))
        ref.current.setMatrixAt(n++, _m)
      }
    }
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, 8]} frustumCulled={false} />
}

/** 所有角色脚下的圆形软阴影 */
function Shadows() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const N = 80
  const geo = useMemo(() => flatDisc(), [])
  const mat = useMemo(() => makeBlobMaterial(), [])
  useFrame(() => {
    let n = 0
    const put = (x: number, z: number, r: number) => {
      _m.compose(_p.set(x, 0.04, z), _q.identity(), _s.set(r, 1, r))
      ref.current.setMatrixAt(n++, _m)
    }
    const p = world.player
    if (!p.dead) put(p.x, p.z, 0.9 * p.size)
    for (const e of world.enemies) if (e.active && n < N - 2) put(e.x, e.z, (0.7 * e.def.scale) / (1 + e.y * 0.1))
    const b = world.boss
    if (b.active) put(b.x, b.z, 3.2 / (1 + b.y * 0.05))
    ref.current.count = n
    ref.current.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, N]} frustumCulled={false} renderOrder={2} />
}

export function Effects() {
  return (
    <>
      <Shadows />
      <Telegraphs />
      <Lines />
      <Rings />
      <Slashes />
      <Spikes />
      {UltimateT && <Suspense fallback={null}><UltimateT /></Suspense>}
      {ProjectilesT ? <Suspense fallback={null}><ProjectilesT /></Suspense> : (
        <>
          <Bullets />
          <Spears />
          <Bolts />
        </>
      )}
      <Coins />
      <Orbs />
    </>
  )
}
