// 灵气：数据和 v1/Blood.tsx 相同（game/fx.ts），液滴画成灵光，雾分成灵雾和敌人的烟尘，地面残痕由主题配色发光。
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { decals, drops, glow, MAX_DECALS, MAX_DROPS, MAX_GLOW, MAX_MIST, mist } from '../../game/fx'
import { makeDecalMaterial, makePointsMaterial } from '../materials'

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _d = new THREE.Vector3()
const Z = new THREE.Vector3(0, 0, 1)
const UP = new THREE.Vector3(0, 1, 0)

/** 灵光：实例化低模球体，沿速度方向拉伸成光丝。加色半透明，单颗偏暗，数量多时也看得见底下的人 */
function Drops() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.46, 0.35), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), [])
  useFrame(() => {
    const m = ref.current
    let n = 0
    const { alive, px, py, pz, vx, vy, vz, size, mode } = drops
    for (let i = 0; i < MAX_DROPS; i++) {
      if (!alive[i]) continue
      const sp = Math.hypot(vx[i], vy[i], vz[i])
      if (sp > 0.01) { _d.set(vx[i] / sp, vy[i] / sp, vz[i] / sp); _q.setFromUnitVectors(Z, _d) } else _q.identity()
      const s = size[i] * (mode[i] ? 0.9 : 1)
      _s.set(s, s, s * (1 + Math.min(sp * 0.07, 3)))
      _p.set(px[i], py[i], pz[i])
      _m.compose(_p, _q, _s)
      m.setMatrixAt(n++, _m)
    }
    m.count = n
    m.instanceMatrix.clearUpdateRanges()
    m.instanceMatrix.addUpdateRange(0, n * 16)
    m.instanceMatrix.needsUpdate = true
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, MAX_DROPS]} frustumCulled={false} renderOrder={6} />
}

/** 地面残痕：只更新被修改的区间 */
function Decals() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const { geo, aBirth, aSeed, aAlpha } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const aBirth = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS), 1)
    const aSeed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS), 1)
    const aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS), 1)
    for (const a of [aBirth, aSeed, aAlpha]) a.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aBirth', aBirth); g.setAttribute('aSeed', aSeed); g.setAttribute('aAlpha', aAlpha)
    return { geo: g, aBirth, aSeed, aAlpha }
  }, [])
  const mat = useMemo(() => makeDecalMaterial(true), [])
  useFrame(() => {
    const m = ref.current
    if (decals.dirtyMax < decals.dirtyMin) return
    const a = decals.dirtyMin, b = decals.dirtyMax
    for (let i = a; i <= b; i++) {
      const s = decals.size[i]
      _q.setFromAxisAngle(UP, decals.rot[i])
      _p.set(decals.x[i], 0.025 + (i % 7) * 0.0015, decals.z[i])
      const k = decals.stretch[i]
      _s.set(s / Math.sqrt(k), 1, s * k)
      _m.compose(_p, _q, _s)
      m.setMatrixAt(i, _m)
      aBirth.array[i] = decals.birth[i]
      aSeed.array[i] = decals.seed[i]
      aAlpha.array[i] = decals.alpha[i]
    }
    const cnt = b - a + 1
    for (const attr of [aBirth, aSeed, aAlpha]) { attr.clearUpdateRanges(); attr.addUpdateRange(a, cnt); attr.needsUpdate = true }
    m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(a * 16, cnt * 16); m.instanceMatrix.needsUpdate = true
    decals.dirtyMin = Infinity; decals.dirtyMax = -1
  }, -1)
  return <instancedMesh ref={ref} args={[geo, mat, MAX_DECALS]} frustumCulled={false} renderOrder={1} />
}

function usePoints(max: number) {
  return useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3)
    const size = new THREE.BufferAttribute(new Float32Array(max), 1)
    const alpha = new THREE.BufferAttribute(new Float32Array(max), 1)
    const color = new THREE.BufferAttribute(new Float32Array(max * 3), 3)
    for (const a of [pos, size, alpha, color]) a.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', pos); g.setAttribute('aSize', size); g.setAttribute('aAlpha', alpha); g.setAttribute('aColor', color)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    return { g, pos, size, alpha, color }
  }, [max])
}

function pointScale(state: { size: { height: number }; camera: THREE.Camera; viewport: { dpr: number } }) {
  const cam = state.camera as THREE.PerspectiveCamera
  return (state.size.height * state.viewport.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2))
}

/** 灵雾（青碧）和敌人的烟尘（灰褐） */
function Mist() {
  const { g, pos, size, alpha, color } = usePoints(MAX_MIST)
  const mat = useMemo(() => makePointsMaterial(false), [])
  useFrame((state) => {
    mat.uniforms.uScale.value = pointScale(state)
    let n = 0
    for (let i = 0; i < MAX_MIST; i++) {
      const l = mist.life[i]
      if (l <= 0) continue
      const k = l / mist.max[i]
      pos.array[n * 3] = mist.px[i]; pos.array[n * 3 + 1] = mist.py[i]; pos.array[n * 3 + 2] = mist.pz[i]
      size.array[n] = mist.size[i] * (1 + (1 - k) * 1.6)
      alpha.array[n] = k * k * (mist.dust[i] ? 0.55 : 0.38)
      if (mist.dust[i]) { color.array[n * 3] = 0.17; color.array[n * 3 + 1] = 0.14; color.array[n * 3 + 2] = 0.11 }
      else { color.array[n * 3] = 0.02; color.array[n * 3 + 1] = 0.19 + (i % 5) * 0.012; color.array[n * 3 + 2] = 0.16 }
      n++
    }
    g.setDrawRange(0, n)
    for (const a of [pos, size, alpha, color]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true }
  }, -1)
  return <points geometry={g} material={mat} frustumCulled={false} renderOrder={5} />
}

/** 火花 / 辉光 */
function Glow() {
  const { g, pos, size, alpha, color } = usePoints(MAX_GLOW)
  const mat = useMemo(() => makePointsMaterial(true), [])
  useFrame((state) => {
    mat.uniforms.uScale.value = pointScale(state)
    let n = 0
    for (let i = 0; i < MAX_GLOW; i++) {
      const l = glow.life[i]
      if (l <= 0) continue
      const k = l / glow.max[i]
      pos.array[n * 3] = glow.px[i]; pos.array[n * 3 + 1] = glow.py[i]; pos.array[n * 3 + 2] = glow.pz[i]
      size.array[n] = glow.size[i] * (0.4 + 0.6 * k)
      alpha.array[n] = k
      color.array[n * 3] = glow.r[i]; color.array[n * 3 + 1] = glow.g[i]; color.array[n * 3 + 2] = glow.b[i]
      n++
    }
    g.setDrawRange(0, n)
    for (const a of [pos, size, alpha, color]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true }
  }, -1)
  return <points geometry={g} material={mat} frustumCulled={false} renderOrder={6} />
}

export default function Blood() {
  return (
    <>
      <Decals />
      <Drops />
      <Mist />
      <Glow />
    </>
  )
}
