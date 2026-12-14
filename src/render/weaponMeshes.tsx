// 血武器的程序化模型。约定：几何体从握持点沿 -Y 方向伸出（与血刃一致），长度单位同血刃（2.75）。
// 写实版挂在 Mixamo 手骨上（握持矩阵自带 0.5 缩放），Demo 版直接挂在程序化手臂末端。
import { useMemo } from 'react'
import * as THREE from 'three'
import type { WeaponId } from '../game/weapons'

export function makeWeaponGeos() {
  const blade = (() => {
    const s = new THREE.Shape()
    s.moveTo(-0.1, 0)
    s.quadraticCurveTo(-0.28, -0.9, -0.12, -2.1)
    s.lineTo(0.02, -2.75)
    s.quadraticCurveTo(0.2, -1.6, 0.13, -0.6)
    s.lineTo(0.1, 0)
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 10 })
    g.translate(0, 0, -0.025)
    g.rotateY(Math.PI / 2)
    return g
  })()
  const fang = blade.clone().scale(0.55, 0.5, 0.55)
  const handle = (len: number, r: number, from = 0.25) => new THREE.CylinderGeometry(r, r * 1.2, len, 8).translate(0, from - len / 2, 0)
  const maulHandle = handle(2.7, 0.1)
  const maulHead = new THREE.IcosahedronGeometry(0.62, 1).scale(1, 1.3, 1).translate(0, -2.75, 0)
  const maulSpikes = (() => {
    const parts: THREE.BufferGeometry[] = []
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2
      const c = new THREE.ConeGeometry(0.13, 0.75, 5)
      c.rotateZ(-Math.PI / 2).rotateY(a).translate(Math.cos(a) * 0.62, -2.75 + (k % 2 ? 0.35 : -0.35), -Math.sin(a) * 0.62)
      parts.push(c)
    }
    parts.push(new THREE.ConeGeometry(0.16, 0.9, 6).rotateX(Math.PI).translate(0, -3.75, 0))
    return mergeGeos(parts)
  })()
  const scytheHandle = handle(4.6, 0.07, 0.5)
  const scytheBlade = (() => {
    const s = new THREE.Shape()
    s.moveTo(0, 0.25)
    s.quadraticCurveTo(1.6, 0.6, 2.6, -1.1)
    s.quadraticCurveTo(1.5, -0.25, 0, -0.25)
    s.lineTo(0, 0.25)
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1, curveSegments: 12 })
    g.translate(0, -4.0, -0.025)
    g.rotateY(Math.PI / 2)
    return g
  })()
  const lance = (() => {
    const parts: THREE.BufferGeometry[] = [new THREE.ConeGeometry(0.16, 6.2, 7).rotateX(Math.PI).translate(0, -3.0, 0)]
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4
      parts.push(new THREE.ConeGeometry(0.06, 0.55, 4).rotateZ(-2.4).rotateY(a).translate(Math.cos(a) * 0.12, -1.6 - k * 0.9, -Math.sin(a) * 0.12))
    }
    return mergeGeos(parts)
  })()
  const cannon = (() => {
    const parts: THREE.BufferGeometry[] = [
      new THREE.CapsuleGeometry(0.3, 0.9, 4, 10).translate(0, -0.55, 0),
      new THREE.TorusGeometry(0.26, 0.09, 8, 16).rotateX(Math.PI / 2).translate(0, -1.2, 0),
      new THREE.SphereGeometry(0.2, 8, 6).translate(0.22, -0.3, 0.1),
      new THREE.SphereGeometry(0.16, 8, 6).translate(-0.2, -0.7, -0.12),
    ]
    return mergeGeos(parts)
  })()
  const muzzle = new THREE.SphereGeometry(0.18, 10, 8).translate(0, -1.2, 0)
  return { blade, fang, maulHandle, maulHead, maulSpikes, scytheHandle, scytheBlade, lance, cannon, muzzle }
}
export type WeaponGeos = ReturnType<typeof makeWeaponGeos>

/** 合并若干无索引/有索引的几何体（只保留 position / normal） */
function mergeGeos(list: THREE.BufferGeometry[]) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g))
  let n = 0
  for (const g of geos) n += g.attributes.position.count
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3)
  let o = 0
  for (const g of geos) {
    pos.set(g.attributes.position.array as Float32Array, o * 3)
    nor.set(g.attributes.normal.array as Float32Array, o * 3)
    o += g.attributes.position.count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  return out
}

export const useWeaponGeos = () => useMemo(() => makeWeaponGeos(), [])

/** 右手持握的武器（不含双爪 / 血鞭，它们单独处理）。refs 用于每帧按当前武器切换可见性 */
export const RIGHT_PROPS: WeaponId[] = ['blade', 'fangs', 'maul', 'scythe', 'lance']

export function PropMeshes({ id, G, liquid, bone, glow, shadow }: { id: WeaponId; G: WeaponGeos; liquid: THREE.Material; bone: THREE.Material; glow: THREE.Material; shadow?: boolean }) {
  switch (id) {
    case 'blade': return <mesh material={liquid} geometry={G.blade} castShadow={shadow} />
    case 'fangs': return <mesh material={liquid} geometry={G.fang} castShadow={shadow} />
    case 'maul': return (
      <>
        <mesh material={bone} geometry={G.maulHandle} castShadow={shadow} />
        <mesh material={liquid} geometry={G.maulHead} castShadow={shadow} />
        <mesh material={bone} geometry={G.maulSpikes} castShadow={shadow} />
      </>
    )
    case 'scythe': return (
      <>
        <mesh material={bone} geometry={G.scytheHandle} castShadow={shadow} />
        <mesh material={liquid} geometry={G.scytheBlade} castShadow={shadow} />
      </>
    )
    case 'lance': return <mesh material={liquid} geometry={G.lance} castShadow={shadow} />
    case 'cannon': return (
      <>
        <mesh material={liquid} geometry={G.cannon} castShadow={shadow} />
        <mesh material={glow} geometry={G.muzzle} />
      </>
    )
    default: return null
  }
}

// ───────── 血鞭：16 段圆柱按程序化曲线摆放（挂在角色根节点的局部空间） ─────────
const SEG = 16
const _pts = new Float32Array((SEG + 1) * 3)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3()
const Y = new THREE.Vector3(0, 1, 0)
export const WHIP_SEGS = SEG

/** 根据玩家出招状态写入血鞭实例矩阵。(hx,hy,hz) 为手在角色局部空间的位置 */
export function writeWhip(mesh: THREE.InstancedMesh, hx: number, hy: number, hz: number, p: { atkActive: boolean; atkStep: number; atkT: number; size: number; weapon: WeaponId }, def: { dur: number; hitAt: number; range: number; arc: number; swing: number } | null, t: number) {
  const size = Math.max(0.5, p.size)
  if (def && p.atkActive) {
    const k = p.atkT / def.dur, hk = def.hitAt / def.dur
    const sw = def.swing || 1
    // 角度从身侧扫到正前方（出手帧）再扫向另一侧；长度先甩出、命中后收回
    const u = k < hk ? -1 + k / hk : (k - hk) / (1 - hk)
    const ang = -sw * u * Math.min(1.6, def.arc * 0.6)
    const ext = k < hk ? 0.3 + 0.7 * (k / hk) ** 1.5 : 1 - 0.65 * ((k - hk) / (1 - hk))
    const len = (def.range * (0.55 + 0.45 * size)) / size * ext
    for (let j = 0; j <= SEG; j++) {
      const f = j / SEG
      const a = ang + sw * 0.55 * f * (1 - ext * 0.6)
      _pts[j * 3] = hx + Math.sin(a) * f * len
      _pts[j * 3 + 1] = hy + (0.7 - hy) * f + Math.sin(f * Math.PI) * 0.35
      _pts[j * 3 + 2] = hz + Math.cos(a) * f * len
    }
  } else {
    // 垂在手边拖地
    for (let j = 0; j <= SEG; j++) {
      const f = j / SEG
      _pts[j * 3] = hx + Math.sin(t * 2 + f * 4) * 0.12 * f
      _pts[j * 3 + 1] = Math.max(0.04, hy - f * 1.6)
      _pts[j * 3 + 2] = hz - f * 0.9 - Math.max(0, f * 1.6 - hy) * 0.8
    }
  }
  for (let j = 0; j < SEG; j++) {
    const ax = _pts[j * 3], ay = _pts[j * 3 + 1], az = _pts[j * 3 + 2]
    _d.set(_pts[j * 3 + 3] - ax, _pts[j * 3 + 4] - ay, _pts[j * 3 + 5] - az)
    const l = _d.length() + 1e-4
    _d.divideScalar(l)
    _q.setFromUnitVectors(Y, _d)
    const r = 0.08 * (1 - (j / SEG) * 0.65)
    _m.compose(_v.set(ax + _d.x * l * 0.5, ay + _d.y * l * 0.5, az + _d.z * l * 0.5), _q, _s.set(r, l * 1.08, r))
    mesh.setMatrixAt(j, _m)
  }
  mesh.count = SEG
  mesh.instanceMatrix.needsUpdate = true
}
