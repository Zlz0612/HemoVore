// 地面贴花（写实版）：标线、斑马线、停止线、箭头、路面字、井盖、雨水箅、油渍、刹车痕、裂缝、焦痕、垃圾……
// 全部按关卡布局程序化摆放，一个实例化网格画完；每个实例带图集里的 uv 矩形与颜色。
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { ArenaDef } from '../game/arena'
import { mulberry32, type Layout } from './layout'
import { buildDecalAtlas, decalRect, DECAL, type DecalKind } from './groundTex'

interface D { k: DecalKind; x: number; z: number; w: number; d: number; rot: number; c?: [number, number, number] }

const WHITE: [number, number, number] = [0.6, 0.6, 0.57]
const YELLOW: [number, number, number] = [0.6, 0.41, 0.07]

/** 朝向 (dx,dz) → 绕 Y 的角度（贴图上方指向该方向） */
const face = (dx: number, dz: number) => Math.atan2(-dx, -dz)

function place(A: ArenaDef, L: Layout): D[] {
  const rnd = mulberry32(A.seed * 13 + 5)
  const out: D[] = []
  const walk = (x: number, z: number, m = 0) => A.regions.some(({ r }) => x > r[0] + m && x < r[1] - m && z > r[2] + m && z < r[3] - m)
  const blocked = (x: number, z: number, pad = 0.6) => A.obstacles.some((o) => Math.abs(x - o.x) < o.hw + pad && Math.abs(z - o.z) < o.hd + pad)
  const push = (d: D) => { if (!blocked(d.x, d.z, Math.min(d.w, d.d) * 0.3)) out.push(d) }
  const hub = A.theme.facade[0] === 'metal_plate'
  const rain = A.theme.weather === 'rain'
  const roads = A.regions.filter((g) => g.kind === 'road')

  for (const g of roads) {
    const [x0, x1, z0, z1] = g.r
    const alongX = x1 - x0 > z1 - z0
    const [a, b] = alongX ? [x0, x1] : [z0, z1]
    const [c0, c1] = alongX ? [z0, z1] : [x0, x1]
    const mid = (c0 + c1) / 2, w = c1 - c0
    // 世界坐标：轴向 t、横向 c
    const P = (t: number, c: number): [number, number] => (alongX ? [t, c] : [c, t])
    const axisRot = alongX ? Math.PI / 2 : 0
    // 路口：其他区域完整覆盖这条路的横截面
    const iv: [number, number][] = []
    for (const h of A.regions) {
      if (h === g) continue
      const [hx0, hx1, hz0, hz1] = h.r
      const [ha, hb] = alongX ? [hx0, hx1] : [hz0, hz1]
      const [hc0, hc1] = alongX ? [hz0, hz1] : [hx0, hx1]
      if (hc0 > c0 + 0.01 || hc1 < c1 - 0.01) continue
      const s = Math.max(a, ha), e = Math.min(b, hb)
      if (e > s) iv.push([s, e])
    }
    iv.sort((p, q) => p[0] - q[0])
    const merged: [number, number][] = []
    for (const v of iv) { const last = merged[merged.length - 1]; if (last && v[0] <= last[1] + 0.01) last[1] = Math.max(last[1], v[1]); else merged.push([...v]) }
    const nearPlaza = (t: number) => A.regions.some((h) => h.kind === 'plaza' && Math.abs((alongX ? (h.r[0] + h.r[1]) / 2 : (h.r[2] + h.r[3]) / 2) - t) < (alongX ? h.r[1] - h.r[0] : h.r[3] - h.r[2]) / 2 + 1)

    // 路口进口：斑马线、停止线、箭头、路面字
    // room：进口段可用长度（两个路口之间各占一半），短街区只画放得下的部分
    const approach = (p: number, sgn: number, room: number) => {
      if (room < 6) return
      // sgn：车流方向（朝路口）；进口段位于 p - sgn*...
      const fx = alongX ? sgn : 0, fz = alongX ? 0 : sgn
      const rx = -fz, rz = fx // 右手侧
      const rc = alongX ? rz : rx // 右侧在横向坐标上的符号
      const at = (dist: number) => p - sgn * dist
      // 斑马线：沿车流方向的长条，横向排开
      for (let c = c0 + 1.0; c <= c1 - 1.0 + 1e-6; c += 1.15) {
        const [x, z] = P(at(2.1), c)
        out.push({ k: 'paint', x, z, w: 0.6, d: 3.2, rot: axisRot, c: WHITE })
      }
      // 停止线：右半幅
      if (room >= 6) { const [x, z] = P(at(4.4), mid + rc * w / 4); out.push({ k: 'paint', x, z, w: w / 2 - 0.6, d: 0.45, rot: axisRot, c: WHITE }) }
      // 箭头：右侧两条车道
      if (room >= 12) for (const lane of [0.125, 0.375]) {
        const [x, z] = P(at(9.5), mid + rc * w * lane)
        push({ k: 'arrow', x, z, w: 1.1, d: 3.6, rot: face(fx, fz), c: WHITE })
      }
      if (room < 19) return
      if (hub) {
        const [x, z] = P(at(15), mid + rc * w / 4)
        push({ k: 'chevron', x, z, w: 3.4, d: 3.4, rot: face(fx, fz), c: YELLOW })
      } else {
        const [x, z] = P(at(16), mid + rc * w / 4)
        push({ k: rain && nearPlaza(p + sgn * 2) ? 'stop' : 'slow', x, z, w: 2.6, d: 3.4, rot: face(fx, fz), c: WHITE })
      }
    }
    merged.forEach(([s, e], i) => {
      const prev = i > 0 ? merged[i - 1][1] : a, next = i < merged.length - 1 ? merged[i + 1][0] : b
      approach(s, 1, i > 0 ? (s - prev) / 2 : s - prev - 6)
      approach(e, -1, i < merged.length - 1 ? (next - e) / 2 : next - e - 6)
    })

    // 路段：junction 之间（去掉斑马线区域）
    const segs: [number, number][] = []
    let cur = a + 3
    for (const [s, e] of merged) { if (s - 5 > cur) segs.push([cur, s - 5]); cur = e + 5 }
    if (b - 3 > cur) segs.push([cur, b - 3])
    const strip = (t0: number, t1: number, c: number, width: number, col: [number, number, number], piece = 6) => {
      for (let t = t0; t < t1 - 0.5; t += piece) {
        const len = Math.min(piece, t1 - t)
        const [x, z] = P(t + len / 2, c)
        out.push({ k: 'paint', x, z, w: width, d: len + 0.02, rot: axisRot, c: col })
      }
    }
    for (const [t0, t1] of segs) {
      // 中线：双黄（中枢为单黄）
      if (hub) strip(t0, t1, mid, 0.2, YELLOW)
      else { strip(t0, t1, mid - 0.17, 0.13, YELLOW); strip(t0, t1, mid + 0.17, 0.13, YELLOW) }
      // 车道分隔虚线
      for (const side of [-1, 1]) for (let t = t0 + 1; t < t1 - 3; t += 7.5) {
        const [x, z] = P(t + 1.5, mid + side * w / 4)
        push({ k: 'paint', x, z, w: 0.15, d: 3, rot: axisRot, c: WHITE })
      }
      // 路沿实线
      for (const side of [-1, 1]) strip(t0, t1, mid + side * (w / 2 - 0.55), 0.15, hub ? YELLOW : WHITE)
      // 井盖：车道中间
      for (let t = t0 + 6 + rnd() * 8; t < t1 - 3; t += 20 + rnd() * 14) {
        const [x, z] = P(t, mid + (rnd() < 0.5 ? -1 : 1) * w * (0.125 + (rnd() < 0.5 ? 0 : 0.25)))
        push({ k: hub ? 'hatch' : 'manhole', x, z, w: 1.15, d: 1.15, rot: rnd() * 6.28 })
      }
      // 雨水箅：路边外侧是墙的地方
      for (const side of [-1, 1]) for (let t = t0 + 4 + rnd() * 6; t < t1 - 2; t += 14 + rnd() * 6) {
        const ce = mid + side * (w / 2 - 0.4)
        const [ox, oz] = P(t, mid + side * (w / 2 + 1.2))
        if (walk(ox, oz)) continue
        const [x, z] = P(t, ce)
        push({ k: hub ? 'vent' : 'drain', x, z, w: 1.0, d: 0.55, rot: axisRot + Math.PI / 2 })
      }
      // 油渍、刹车痕
      for (let t = t0 + rnd() * 10; t < t1; t += 9 + rnd() * 14) {
        const [x, z] = P(t, mid + (rnd() - 0.5) * w * 0.8)
        const s = 1.2 + rnd() * 2
        push({ k: 'oil', x, z, w: s, d: s * (0.7 + rnd() * 0.6), rot: rnd() * 6.28 })
      }
      if (!hub && t1 - t0 > 16 && rnd() < 0.7) {
        const [x, z] = P(t0 + 4 + rnd() * (t1 - t0 - 12), mid + (rnd() - 0.5) * w * 0.5)
        push({ k: 'skid', x, z, w: 1.9, d: 6 + rnd() * 5, rot: axisRot + (rnd() - 0.5) * 0.25 })
      }
    }
  }

  // 出怪口：封锁线前的黄黑警示带
  for (const g of A.gates) {
    const x = g.x + g.dx * 2.2, z = g.z + g.dz * 2.2
    out.push({ k: 'hazard', x, z, w: g.half * 2 - 1, d: 0.9, rot: face(g.dx, g.dz) })
    if (hub) {
      const nx = g.x + g.dx * 6, nz = g.z + g.dz * 6
      push({ k: 'noEntry', x: nx, z: nz, w: 5.2, d: 3.2, rot: face(-g.dx, -g.dz), c: YELLOW })
    }
  }

  // 随机散布（避开障碍物）
  const randWalk = (m = 1.5): [number, number] => {
    for (let t = 0; t < 60; t++) {
      const x = (rnd() - 0.5) * 150, z = (rnd() - 0.5) * 150
      if (walk(x, z, m) && !blocked(x, z, 1)) return [x, z]
    }
    return [0, 0]
  }
  const nCrack = hub ? 18 : 34
  for (let i = 0; i < nCrack; i++) { const [x, z] = randWalk(); const s = 1.8 + rnd() * 3.5; push({ k: 'crack', x, z, w: s, d: s, rot: rnd() * 6.28, c: [0.8, 0.8, 0.8] }) }
  const nScorch = hub ? 16 : rain ? 9 : 4
  for (let i = 0; i < nScorch; i++) { const [x, z] = randWalk(3); const s = 2.5 + rnd() * 3.5; push({ k: 'scorch', x, z, w: s, d: s, rot: rnd() * 6.28 }) }
  // 车辆底下油渍
  for (const o of A.obstacles) if (['car', 'police', 'van', 'truck'].includes(o.kind)) out.push({ k: 'oil', x: o.x + (rnd() - 0.5), z: o.z + (rnd() - 0.5), w: 2.6, d: 3.4, rot: rnd() * 6.28 })
  // 墙脚垃圾
  if (!hub) for (let i = 0; i < 46 && L.curbs.length; i++) {
    const c = L.curbs[Math.floor(rnd() * L.curbs.length)]
    const along = c.w > c.d
    const x = c.x + (along ? (rnd() - 0.5) * c.w : 0), z = c.z + (along ? 0 : (rnd() - 0.5) * c.d)
    // 路缘外侧是墙：往可走的一侧挪 1.4m
    const dx = along ? 0 : (walk(x + 1.6, z) ? 1.4 : -1.4), dz = along ? (walk(x, z + 1.6) ? 1.4 : -1.4) : 0
    push({ k: 'litter', x: x + dx, z: z + dz, w: 1.3, d: 1.3, rot: rnd() * 6.28 })
  }
  // 广场井盖 / 中枢检修盖板与通风口
  const plazas = A.regions.filter((g) => g.kind === 'plaza')
  for (const g of plazas) {
    const [x0, x1, z0, z1] = g.r
    const n = hub ? 22 : Math.round(((x1 - x0) * (z1 - z0)) / 900)
    for (let i = 0; i < n; i++) {
      let x = x0 + 3 + rnd() * (x1 - x0 - 6), z = z0 + 3 + rnd() * (z1 - z0 - 6)
      if (Math.hypot(x, z) < 16) continue
      if (hub) { x = (Math.floor(x / 7) + 0.5) * 7; z = (Math.floor(z / 7) + 0.5) * 7 }
      push({ k: hub ? (i % 2 ? 'vent' : 'hatch') : 'manhole', x, z, w: hub ? 2 : 1.15, d: hub ? 2 : 1.15, rot: hub ? 0 : rnd() * 6.28 })
    }
  }
  return out
}

export function GroundDecals({ A, L }: { A: ArenaDef; L: Layout }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const items = useMemo(() => place(A, L), [A, L])
  const { geo, mat } = useMemo(() => {
    const { map, normalMap } = buildDecalAtlas()
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const mat = new THREE.MeshStandardMaterial({
      map, normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.72, metalness: 0,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    })
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aRect;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv = uv * aRect.zw + aRect.xy;
          #ifdef USE_NORMALMAP
            vNormalMapUv = vMapUv;
          #endif`)
    }
    mat.customProgramCacheKey = () => 'gdecal'
    return { geo, mat }
  }, [])
  useEffect(() => () => { mat.map?.dispose(); mat.normalMap?.dispose(); mat.dispose(); geo.dispose() }, [geo, mat])
  useLayoutEffect(() => {
    const mesh = ref.current
    const rect = new Float32Array(items.length * 4)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    const col = new THREE.Color()
    items.forEach((d, i) => {
      // 叠放次序：越靠后越高一点点，避免同层闪烁
      p.set(d.x, 0.018 + (i % 7) * 0.0006, d.z)
      q.setFromAxisAngle(up, d.rot)
      s.set(d.w, 1, d.d)
      m.compose(p, q, s)
      mesh.setMatrixAt(i, m)
      rect.set(decalRect(DECAL[d.k]), i * 4)
      const c = d.c ?? [1, 1, 1]
      mesh.setColorAt(i, col.setRGB(c[0], c[1], c[2]))
    })
    geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4))
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, geo])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} receiveShadow renderOrder={1} />
}
