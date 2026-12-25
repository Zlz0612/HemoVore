// 玩家：黑袍魔修。出招姿态表、时机和手臂支点同 v1/Player.tsx；两腿间距比 v1 窄（0.15 对 0.2），免得顶穿下摆。
// 几何体和材质全换，另加布料、长发、飘带的摆动，受伤时比 v1 多闪一下灰白。
// 做法：下摆、袖口、长发各是一个网格，在顶点着色器里按「惯性 + 腿的位置 + 地面」算偏移，每帧只改几个 uniform。
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { WEAPONS, type AnimKey, type WeaponId } from '../../game/weapons'
import { world } from '../../game/world'
import { WHIP_SEGS, writeWhip } from '../weaponMeshes'
import { angleDiff, damp, dampAngle, lerp, TAU } from '../../game/math'
import { shared } from '../materials'
import { HELD, Relic, useArmory } from './weapons'
import { INK, ball, build, cone, lathe, makeCloth, plate, ring, tube, weld, type Part, type V3 } from './kit'

// ───────── 姿态表：与 v1 完全一致 ─────────
interface Key { R: V3; L: V3; tw: number; cr: number; pitch: number }
interface Anim { wind: Key; hit: Key; end: Key; spin?: boolean }

const REST_R: V3 = [0, 0, -0.18], REST_L: V3 = [0, 0, 0.18]
const K = (R: V3, L: V3, tw = 0, cr = 0, pitch = 0): Key => ({ R, L, tw, cr, pitch })
const REST = K(REST_R, REST_L)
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
const ease = (x: number) => 1 - Math.pow(1 - x, 3)
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

// ───────── 建模工具（只在加载时跑一次，可以随便 new）─────────
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** 参数曲面：u 沿横向（从上往下看逆时针，0 = 正前方起），v 从上到下。正面 = dv × du */
type Surf = (u: number, v: number) => THREE.Vector3

const E = 1e-3
function normalAt(f: Surf, u: number, w: number) {
  const du = f(u + E, w).sub(f(u - E, w)), dv = f(u, w + E).sub(f(u, w - E))
  return dv.cross(du).normalize()
}

/** 有厚度、四边封口的布片。off = 沿法线外移，用来把滚边、衬里叠在同一张曲面上 */
function sheet(f: Surf, su: number, sv: number, o: { u?: [number, number]; v?: [number, number]; off?: number; thick?: number; closed?: boolean } = {}) {
  const { u: [u0, u1] = [0, 1], v: [v0, v1] = [0, 1], off = 0, thick = 0.02, closed = false } = o
  const pos: number[] = [], idx: number[] = [], W = su + 1, N = W * (sv + 1)
  for (const d of [off, off - thick]) for (let j = 0; j <= sv; j++) for (let i = 0; i <= su; i++) {
    const a = u0 + (u1 - u0) * i / su, b = v0 + (v1 - v0) * j / sv
    f(a, b).addScaledVector(normalAt(f, a, b), d).toArray(pos, pos.length)
  }
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, c, b, b, c, d)
  for (let j = 0; j < sv; j++) for (let i = 0; i < su; i++) {
    const a = j * W + i
    quad(a, a + 1, a + W, a + W + 1); quad(N + a + 1, N + a, N + a + W + 1, N + a + W)
  }
  for (let i = 0; i < su; i++) { const b = sv * W + i; quad(N + i, N + i + 1, i, i + 1); quad(b, b + 1, N + b, N + b + 1) }
  if (!closed) for (let j = 0; j < sv; j++) { const a = j * W, b = a + su; quad(N + a, a, N + a + W, a + W); quad(b, N + b, b + W, N + b + W) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  if (closed) { // 首尾两列是同一条边，法线取平均，不然有一道缝
    const n = g.attributes.normal as THREE.BufferAttribute, a = v(0, 0, 0), b = v(0, 0, 0)
    for (let k = 0; k < N * 2; k += W) {
      a.fromBufferAttribute(n, k).add(b.fromBufferAttribute(n, k + su)).normalize()
      n.setXYZ(k, a.x, a.y, a.z); n.setXYZ(k + su, a.x, a.y, a.z)
    }
  }
  return g
}

/** 沿折线扫出一根条：w 半宽、t 半厚，可以随长度变化。sides = 4 时是扁带，更多就是发束 */
function sweep(P: THREE.Vector3[], N: THREE.Vector3[], w: (f: number) => number, t: (f: number) => number, sides = 4) {
  const pos: number[] = [], idx: number[] = [], n = P.length, ph = sides === 4 ? Math.PI / 4 : 0
  const T = v(0, 0, 0), B = v(0, 0, 0), M = v(0, 0, 0)
  for (let i = 0; i < n; i++) {
    T.copy(P[Math.min(n - 1, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize()
    B.crossVectors(T, N[i]).normalize(); M.crossVectors(B, T)
    const f = i / (n - 1), q = sides === 4 ? Math.SQRT2 : 1
    for (let k = 0; k < sides; k++) {
      const a = ph + (k / sides) * TAU, c = Math.cos(a) * w(f) * q, s = Math.sin(a) * t(f) * q
      pos.push(P[i].x + B.x * c + M.x * s, P[i].y + B.y * c + M.y * s, P[i].z + B.z * c + M.z * s)
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const a = i * sides + k, b = i * sides + (k + 1) % sides
    idx.push(a, a + sides, b, b, a + sides, b + sides)
  }
  for (let k = 1; k < sides - 1; k++) { idx.push(0, k, k + 1); const e = (n - 1) * sides; idx.push(e, e + k + 1, e + k) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  if (sides > 4) { g.computeVertexNormals(); return g }
  const h = g.toNonIndexed(); g.dispose(); h.computeVertexNormals()
  return h
}

/** 在曲面上画线（灵纹、滚边）：path 是 uv 折线 */
function trace(f: Surf, path: [number, number][], w: number, off = 0.012) {
  const N = path.map(([a, b]) => normalAt(f, a, b))
  return sweep(path.map(([a, b], i) => f(a, b).addScaledVector(N[i], off)), N, () => w, () => 0.007)
}
const seg = (n: number, f: (k: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => f(i / n))

/** 发束：控制点做样条，中段最宽、末端收尖。n = 扁的那一面朝哪边，null = 按宽度方向恒为 X 推出来（弯得厉害的马尾用） */
function lock(pts: V3[], w: number, t: number, n: V3 | null = [0, 0, 1], root = 0.6, segs = 10) {
  const P = new THREE.CatmullRomCurve3(pts.map((p) => v(...p))).getPoints(segs)
  const N = P.map((_, i) => n ? v(...n) : v(1, 0, 0).cross(P[Math.min(segs, i + 1)].clone().sub(P[Math.max(0, i - 1)])).normalize())
  const k = (f: number) => (f < 0.35 ? lerp(root, 1, f / 0.35) : Math.pow(Math.max(0, 1 - (f - 0.35) / 0.65), 0.7)) + 0.02
  return sweep(P, N, (f) => w * k(f), (f) => t * k(f), 6)
}

// ───────── 衣服 ─────────
const ROBE = '#151822', ROBE2 = '#1f2230', PURPLE = '#371d63', DEEP = '#1c1033', SKIN = '#8f6f5e', LINE = '#16c4a0', GOLD = '#c98f2e'
const FLAT = 0.72
/** 躯干截面：高度 → 半径（收腰） */
const PROFILE: [number, number][] = [[0.86, 0.3], [0.98, 0.268], [1.06, 0.268], [1.2, 0.32], [1.35, 0.375], [1.46, 0.41], [1.525, 0.4], [1.575, 0.3], [1.62, 0.18], [1.67, 0.125]]
function torsoR(y: number) {
  for (let i = 1; i < PROFILE.length; i++) if (y <= PROFILE[i][0]) {
    const [y0, r0] = PROFILE[i - 1], [y1, r1] = PROFILE[i]
    return lerp(r0, r1, clamp((y - y0) / (y1 - y0), 0, 1))
  }
  return 0.125
}
/** 躯干曲面：u = 角度 / 2π，v = 高度取负（这样 v 往下增大） */
const TORSO: Surf = (u, w) => { const r = torsoR(-w), a = u * TAU; return v(Math.sin(a) * r, -w, Math.cos(a) * r * FLAT) }
const deg = (d: number) => d / 360

function makeTorso(tier: number) {
  const dim = tier === 0 ? 0.6 : 1.0 + tier * 0.08
  const p: Part[] = [{ g: lathe([...PROFILE].map(([y, r]) => [r, y] as [number, number]), 20).scale(1, 1, FLAT), color: ROBE }]
  // 交领：先压左襟，再压右襟（右衽），露出一线暗紫衬里
  const collar = (s: number, off: number, d: number) => seg(10, (k) => [deg(s * lerp(62, -24 - d, Math.pow(k, 0.8))), -lerp(1.625, 1.05, k)])
  p.push({ g: trace(TORSO, collar(1, 0, 0), 0.05, 0.014), color: PURPLE })
  p.push({ g: trace(TORSO, collar(-1, 0, 4), 0.056, 0.024), color: ROBE2 })
  p.push({ g: trace(TORSO, collar(-1, 0, 4), 0.013, 0.036), color: LINE, glow: dim })
  if (tier > 0) p.push({ g: trace(TORSO, collar(1, 0, 0).slice(0, 7), 0.011, 0.026), color: LINE, glow: dim * 0.8 })
  // 领口立起一圈
  p.push({ g: tube(0.15, 0.13, 0.09, 14, true).scale(1, 1, 0.85).translate(0, 1.67, 0.01), color: ROBE2 })
  p.push({ g: tube(0.143, 0.125, 0.085, 14, true).scale(-1, 1, 0.85).translate(0, 1.67, 0.01), color: PURPLE })
  // 腰封：宽带、上下细边、正面结
  const belt: Surf = (u, w) => { const a = u * TAU, r = 0.292 - Math.sin(clamp((1.1 + w) / 0.17, 0, 1) * Math.PI) * 0.008; return v(Math.sin(a) * r, -w, Math.cos(a) * r * 0.76) }
  p.push({ g: sheet(belt, 20, 2, { v: [-1.1, -0.93], thick: 0.04, closed: true }), color: PURPLE })
  const edge = tier >= 2 ? GOLD : ROBE2
  for (const y of [1.1, 0.93]) p.push({ g: trace(belt, seg(20, (k) => [k, -y]), 0.014, 0.009), color: edge, glow: tier >= 2 ? 0.35 : 0 })
  if (tier > 0) p.push({ g: trace(belt, seg(20, (k) => [k, -1.015]), 0.011, 0.009), color: LINE, glow: dim * 0.8 })
  p.push({ g: ball(0.055, 8, 6).scale(1.2, 1, 0.5).translate(0, 1.015, 0.235), color: tier >= 2 ? GOLD : ROBE2, glow: tier >= 2 ? 0.4 : 0 })
  if (tier > 0) p.push({ g: ball(0.03, 8, 6).translate(0, 1.015, 0.258), color: LINE, glow: 2 })

  // 背后阵纹：外圈、内菱、中间一只竖瞳，四角短笔。平面坐标投到背上
  const back = (x: number, y: number): [number, number] => [0.5 + Math.asin(clamp(-x / torsoR(y), -0.98, 0.98)) / TAU, -y]
  const cy = 1.33, draw = (pts: [number, number][], w: number, g = 1, c: string = LINE) => p.push({ g: trace(TORSO, pts.map(([x, y]) => back(x, cy + y)), w, 0.012), color: c, glow: dim * g })
  const circ = (r: number, a0: number, a1: number, n: number) => seg(n, (k) => { const a = lerp(a0, a1, k); return [Math.sin(a) * r, Math.cos(a) * r] })
  if (tier === 0) draw(circ(0.2, 0.7, 5.2, 18), 0.011) // 残缺的圈
  else {
    draw(circ(0.215, 0, TAU, 28), 0.014)
    draw([[0, 0.15], [0.15, 0], [0, -0.15], [-0.15, 0], [0, 0.15]].flatMap((a, i, l) => (i < 4 ? [a, [(a[0] + l[i + 1][0]) / 2, (a[1] + l[i + 1][1]) / 2]] : [a])) as [number, number][], 0.01)
    draw(seg(6, (k) => [Math.sin(k * Math.PI) * 0.045, lerp(0.09, -0.09, k)]), 0.01); draw(seg(6, (k) => [-Math.sin(k * Math.PI) * 0.045, lerp(0.09, -0.09, k)]), 0.01)
    for (const a of [0.785, 2.356, 3.927, 5.498]) draw([[Math.sin(a) * 0.235, Math.cos(a) * 0.235], [Math.sin(a) * 0.3, Math.cos(a) * 0.3]].slice(0, 2) as [number, number][], 0.012, 0.9, tier >= 2 ? GOLD : LINE)
  }
  // 肩披：从颈侧顺着肩线搭到上臂，盖住袖根
  for (const s of [1, -1]) {
    const f: Surf = (u, w) => {
      const q = (u - 0.5) * 2, k = Math.max(w, 0), b = s * (TAU / 4) + q * lerp(0.95, 0.5, k), len = 1 - 0.2 * q * q
      const rag = tier === 0 ? Math.abs(((u * 5) % 1) - 0.5) * 0.1 * k : 0
      const r = 0.12 + ((tier === 3 ? 0.6 : 0.5) - rag) * k * len, tip = tier === 3 ? 0.2 * Math.pow(k * len, 7) : 0 // 元婴的肩披尾端上翘
      return v(Math.sin(b) * r, 1.655 - 0.17 * Math.pow(k * len, 2.5) - Math.abs(q) * 0.045 * k + tip, Math.cos(b) * r * 0.8)
    }
    p.push({ g: sheet(f, tier === 0 ? 20 : 12, 8, { off: 0.012, thick: 0.02 }), color: ROBE2 })
    if (tier > 0) p.push({ g: trace(f, seg(14, (k) => [lerp(0.02, 0.98, k), 0.96]), 0.011, 0.018), color: tier >= 2 ? GOLD : LINE, glow: tier >= 2 ? 0.7 : dim })
    if (tier === 3) p.push({ g: trace(f, seg(12, (k) => [lerp(0.08, 0.92, k), 0.8]), 0.009, 0.018), color: LINE, glow: dim })
  }
  // 胸口金丹
  if (tier >= 2) {
    p.push({ g: ball(0.042, 10, 8).scale(1, 1, 0.6).translate(0, 1.27, 0.262), color: '#ffc65a', glow: 3 })
    p.push({ g: ring(0.07, 0.009, 18, 5).translate(0, 1.27, 0.262), color: GOLD, glow: 0.8 })
  }
  // 元婴：云肩，前后五片如意形花瓣，金边青线
  if (tier >= 3) {
    const petals: [number, number, number][] = [[33, 0.42, 0.27], [-33, 0.42, 0.27], [147, 0.42, 0.29], [-147, 0.42, 0.29], [180, 0.34, 0.36]]
    for (const [d, half, reach] of petals) {
      const a = (d / 360) * TAU
      const f: Surf = (u, w) => {
        const q = (u - 0.5) * 2, len = 1 - 0.55 * Math.pow(Math.abs(q), 1.6)
        return TORSO((a + q * half * (0.9 + w * 0.5)) / TAU, -lerp(1.645, 1.645 - reach, w * len)) // 贴着前胸后背
      }
      p.push({ g: sheet(f, 10, 8, { off: 0.05, thick: 0.024 }), color: ROBE })
      p.push({ g: trace(f, seg(12, (k) => [lerp(0.03, 0.97, k), 0.97]), 0.013, 0.056), color: GOLD, glow: 0.7 })
      p.push({ g: trace(f, seg(10, (k) => [lerp(0.14, 0.86, k), 0.72]), 0.009, 0.056), color: LINE, glow: 1.6 })
    }
  }
  return build(p)
}

/** 下摆：前左右、侧左右、后共五片，侧面高开衩；内层短裙挡住胯部 */
interface Flap { a0: number; a1: number; y1: number; r1: number; id: number; su: number }
function flapSurf({ a0, a1, y1, r1 }: Flap, hem: (u: number) => number, r0 = 0.285): Surf {
  return (u, w) => {
    const a = lerp(a0, a1, u), s = Math.pow(Math.max(w, 0), 1.05)
    const r = lerp(r0, r1, s) + Math.cos(a * 13) * 0.036 * w * w + Math.sin(a * 5) * 0.012 * w
    return v(Math.sin(a) * r, lerp(1.0, y1 + hem(u), w), Math.cos(a) * r * lerp(0.76, 0.96, w))
  }
}
/** 破口：几个深浅不一的豁口 */
const torn = (id: number) => (u: number) => {
  const k = u * 9 + id * 3.7, z = Math.abs((k % 1) - 0.5) * 2
  return 0.05 + z * 0.13 * (0.45 + 0.55 * Math.abs(Math.sin(id * 5.1 + Math.floor(k) * 2.3))) + (Math.sin(k * 0.9 + id) > 0.72 ? 0.17 : 0)
}
/** 云头卷纹：一条尾巴接一个螺旋 */
const curl = (cu: number, cv: number, r: number, s: number, tail: number) => [
  ...seg(5, (k) => [cu - s * r * lerp(2.7, 1, k), cv + tail * Math.pow(1 - k, 2) + r * 0.2 * (1 - k)] as [number, number]),
  ...seg(14, (k) => { const a = k * 8.2, q = r * (1 - k * 0.78); return [cu - s * Math.cos(a) * q, cv - Math.sin(a) * q * 0.62] as [number, number] }).slice(1),
]

function makeSkirt(tier: number) {
  const p: Part[] = [], loose: number[] = []
  // layer：叠在一起的几层被腿顶到时各自离腿多远，不然会挤到同一个面上互相闪
  const add = (part: Part, id: number, layer = 0) => { p.push(part); loose.push(id, layer) }
  const dim = tier === 0 ? 0.6 : 1.0 + tier * 0.08
  const long = tier === 0 ? 0.04 : tier === 3 ? -0.05 : 0
  const R = 0.6 + (tier === 3 ? 0.07 : 0)
  const flaps: Flap[] = [
    { a0: 0.2, a1: 1.16, y1: 0.24 + long, r1: R, id: 0.1, su: 9 }, { a0: -1.16, a1: -0.2, y1: 0.24 + long, r1: R, id: 0.35, su: 9 },
    { a0: 1.24, a1: 2.06, y1: 0.2 + long, r1: R + 0.02, id: 0.6, su: 8 }, { a0: -2.06, a1: -1.24, y1: 0.2 + long, r1: R + 0.02, id: 0.8, su: 8 },
    { a0: 2.14, a1: 4.143, y1: 0.16 + long, r1: R + 0.08, id: 0.95, su: 18 },
  ]
  flaps.forEach((fl, i) => {
    const f = flapSurf(fl, tier === 0 ? torn(i + 1) : (u) => -0.05 * Math.sin(u * Math.PI))
    const su = tier === 0 ? fl.su * 2 : fl.su
    add({ g: sheet(f, su, 7, { thick: 0.014 }), color: i === 2 || i === 3 ? ROBE2 : ROBE }, fl.id)
    add({ g: sheet(f, su, 7, { u: [0.012, 0.988], v: [0, 0.985], off: -0.018, thick: 0.01 }), color: PURPLE }, fl.id, -0.032)
    if (tier === 0) {
      // 炼气：只剩几段断断续续的暗纹
      const cut: [number, number][] = i === 4 ? [[0.12, 0.3], [0.52, 0.78]] : [[0.2, 0.62]]
      for (const [a, b] of cut) add({ g: trace(f, seg(6, (k) => [lerp(a, b, k), 0.8]), 0.012), color: LINE, glow: dim }, fl.id, 0.01)
      return
    }
    // 下沿：一条亮边、一条细线；开衩两侧也走线
    add({ g: trace(f, seg(su, (k) => [lerp(0.015, 0.985, k), 0.97]), 0.015), color: LINE, glow: dim }, fl.id, 0.01)
    add({ g: trace(f, seg(su, (k) => [lerp(0.05, 0.95, k), 0.885]), 0.008), color: tier >= 2 ? GOLD : LINE, glow: tier >= 2 ? 0.7 : dim * 0.6 }, fl.id, 0.01)
    for (const u of i < 2 ? [i === 0 ? 0.03 : 0.97] : i === 4 ? [0.025, 0.975] : []) add({ g: trace(f, seg(7, (k) => [u, lerp(0.12, 0.95, k)]), 0.009), color: LINE, glow: dim }, fl.id, 0.01)
    // 卷云纹
    const cloud = tier >= 2 ? GOLD : LINE, cg = tier >= 2 ? 0.8 : dim * 0.6
    if (i === 4) for (const s of [1, -1]) {
      add({ g: trace(f, curl(0.5 + s * 0.23, 0.66, 0.075, s, 0.14), 0.011), color: cloud, glow: cg }, fl.id, 0.01)
    } else if (i < 2) add({ g: trace(f, curl(0.55, 0.68, 0.15, i === 0 ? 1 : -1, 0.12), 0.01), color: cloud, glow: cg }, fl.id, 0.01)
  })
  // 内层：前后短片，暗紫，走动时从衩里露出来
  for (const [c, half, y1] of [[0, 0.62, 0.42], [Math.PI, 1.0, 0.4]]) {
    const f = flapSurf({ a0: c - half, a1: c + half, y1, r1: 0.42, id: 0, su: 6 }, () => 0, 0.26)
    add({ g: sheet(f, 8, 5, { thick: 0.014 }), color: DEEP }, 0.5, -0.065)
  }
  // 腰带垂下的两条绦带，外加一块玉佩
  for (const [a, len, w, id] of [[0.1, 0.62, 0.05, 0.2], [-0.13, 0.52, 0.045, 0.7]]) {
    const f = flapSurf({ a0: a - w * 1.6, a1: a + w * 1.6, y1: 1.0 - len, r1: 0.53, id, su: 2 }, (u) => (tier === 0 ? 0.05 * u : 0.04 * Math.abs(u - 0.5) * 2), 0.31)
    add({ g: sheet(f, 2, 8, { thick: 0.012, off: 0.012 }), color: PURPLE }, id, 0.03)
    if (tier > 0) add({ g: trace(f, seg(4, (k) => [lerp(0.05, 0.95, k), 0.9]), 0.014, 0.024), color: tier >= 2 ? GOLD : LINE, glow: tier >= 2 ? 0.7 : dim }, id, 0.042)
  }
  if (tier === 1 || tier === 2) {
    const a = 0.62, P = [1.0, 0.86, 0.74].map((y, i) => v(Math.sin(a) * (0.32 + i * 0.05), y, Math.cos(a) * (0.27 + i * 0.05)))
    add({ g: sweep(P, P.map(() => v(Math.sin(a), 0, Math.cos(a))), () => 0.008, () => 0.008), color: GOLD }, 0.4)
    add({ g: ring(0.045, 0.017, 14, 6).rotateY(a).translate(P[2].x, P[2].y - 0.05, P[2].z), color: INK.jade, glow: 0.4 }, 0.4)
  }
  // 元婴：腰间多一层短叶裙，金边
  if (tier >= 3) for (let i = 0; i < 6; i++) {
    const c = 0.52 + (i / 6) * TAU, id = 0.15 + i * 0.13
    const f = flapSurf({ a0: c - 0.42, a1: c + 0.42, y1: 0.62, r1: 0.55, id, su: 6 }, (u) => 0.16 * Math.pow(Math.abs(u - 0.5) * 2, 1.7), 0.305)
    add({ g: sheet(f, 8, 4, { off: 0.02, thick: 0.014 }), color: ROBE2 }, id, 0.03)
    add({ g: trace(f, seg(10, (k) => [lerp(0.03, 0.97, k), 0.96]), 0.014, 0.03), color: GOLD, glow: 0.8 }, id, 0.042)
  }
  const counts = p.map(({ g }) => (g.index ? g.index.count : g.attributes.position.count))
  const g = build(p, false), arr = new Float32Array(g.attributes.position.count * 2)
  let o = 0
  counts.forEach((n, i) => { for (let k = 0; k < n; k++) { arr[o++] = loose[i * 2]; arr[o++] = loose[i * 2 + 1] } })
  g.setAttribute('aLoose', new THREE.BufferAttribute(arr, 2))
  return weld(g)
}

/** 手臂：上臂衣料、护腕、握拳的手。拳心在 y = -0.82（武器握持点） */
function makeArm(tier: number, s: 1 | -1) {
  const p: Part[] = [
    { g: tube(0.095, 0.09, 0.4, 10).translate(0, -0.2, 0), color: ROBE },
    { g: tube(0.09, 0.068, 0.46, 10).translate(0, -0.54, 0), color: DEEP },
    { g: tube(0.082, 0.074, 0.14, 10).translate(0, -0.69, 0), color: ROBE2 },
    { g: tube(0.086, 0.086, 0.02, 10).translate(0, -0.625, 0), color: tier >= 2 ? GOLD : LINE, glow: tier === 0 ? 0.4 : tier >= 2 ? 0.6 : 1.2 },
    // 拳：掌、四指、拇指
    { g: ball(0.072, 9, 7).scale(0.86, 1.12, 1).translate(0, -0.82, 0), color: SKIN },
    { g: tube(0.03, 0.024, 0.1, 6).rotateX(0.5).translate(-s * 0.012 + s * 0.05, -0.83, 0.05), color: SKIN },
  ]
  for (let i = 0; i < 4; i++) p.push({ g: ball(0.025, 6, 5).scale(1.7, 0.85, 1.2).translate(-s * 0.03, -0.775 - i * 0.034, 0.055), color: SKIN })
  return build(p)
}
/** 宽袖：袖口后侧垂得更低，抬手时自然挂在手臂下方 */
function makeSleeve(tier: number) {
  const dim = tier === 0 ? 0.6 : 1.0 + tier * 0.08
  const f: Surf = (u, w) => {
    const a = u * TAU, back = Math.pow(Math.max(0, -Math.cos(a)), 1.5), s = Math.pow(Math.max(w, 0), 1.8)
    const rag = tier === 0 ? Math.abs(((u * 11) % 1) - 0.5) * 0.16 * (0.5 + 0.5 * Math.sin(u * 23)) : 0
    const y = lerp(0.05, -0.585 - back * (tier === 0 ? 0.14 : 0.25) + rag, w)
    // 顶端收成圆肩，和手臂一体
    const cap = Math.sqrt(Math.max(1e-4, 1 - Math.pow(1 - clamp(w / 0.2, 0, 1), 2)))
    return v(Math.sin(a) * lerp(0.118, 0.215, s) * cap, y, Math.cos(a) * lerp(0.116, 0.265, s) * cap - s * 0.05)
  }
  const p: Part[] = [
    { g: sheet(f, tier === 0 ? 33 : 18, 12, { off: 0.012, thick: 0.014, closed: true }), color: ROBE },
    { g: sheet(f, tier === 0 ? 33 : 18, 4, { v: [0.3, 0.985], off: -0.005, thick: 0.01, closed: true }), color: PURPLE },
  ]
  if (tier === 0) p.push({ g: trace(f, seg(8, (k) => [lerp(0.55, 0.85, k), 0.78]), 0.011, 0.02), color: LINE, glow: dim })
  else {
    p.push({ g: trace(f, seg(18, (k) => [k, 0.96]), 0.015, 0.02), color: LINE, glow: dim })
    p.push({ g: trace(f, seg(18, (k) => [k, 0.84]), 0.009, 0.02), color: tier >= 2 ? GOLD : LINE, glow: tier >= 2 ? 0.7 : dim * 0.6 })
  }
  return build(p)
}

function makeHead(tier: number) {
  const skull = ball(0.185, 18, 14), a = skull.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < a.count; i++) { // 下颌收窄、下巴略前
    const y = a.getY(i), k = Math.max(0, -y / 0.185)
    a.setXYZ(i, a.getX(i) * (0.94 - k * k * 0.36), y * (1.06 + k * 0.12), a.getZ(i) * (1 - k * 0.1) + k * 0.018)
  }
  skull.computeVertexNormals()
  const p: Part[] = [
    { g: skull, color: SKIN },
    { g: tube(0.07, 0.08, 0.16, 10).translate(0, -0.2, -0.03), color: SKIN },
    { g: cone(0.012, 0.05, 4).rotateX(-0.25).translate(0, -0.035, 0.187), color: SKIN },
    { g: ball(0.03, 6, 4).scale(1, 0.16, 0.4).translate(0, -0.108, 0.168), color: '#7a4a48' },
    // 发壳：盖住头顶和后脑，露出脸
    { g: new THREE.SphereGeometry(0.205, 18, 10, 0, TAU, 0, 1.95).scale(1, 1.06, 1.06).rotateX(-0.72).translate(0, 0.01, -0.02), color: INK.hair },
    // 额间灵纹
    { g: ball(0.02, 6, 5).scale(0.5, 1.5, 0.5).translate(0, 0.085, 0.18), color: LINE, glow: tier === 0 ? 1 : 2.6 },
  ]
  for (const s of [1, -1]) {
    p.push({ g: ball(0.042, 8, 6).scale(1, 0.36, 0.45).rotateZ(s * 0.24).translate(s * 0.074, 0.012, 0.166), color: '#5ff5da', glow: 2.6 })
    p.push({ g: sweep([v(s * 0.028, 0.034, 0.183), v(s * 0.08, 0.052, 0.176), v(s * 0.13, 0.072, 0.146)], [v(0, 0, 1), v(0, 0, 1), v(s * 0.4, 0, 1)], (k) => 0.011 * (1.1 - k * 0.6), () => 0.007), color: INK.hair })
    p.push({ g: lock([[s * 0.1, 0.17, 0.06], [s * 0.19, 0.06, 0.05], [s * 0.198, -0.07, 0.0], [s * 0.15, -0.2, -0.07]], 0.075, 0.03, [s, 0.1, 0.1], 0.8), color: INK.hair })
    // 中分刘海
    p.push({ g: lock([[s * 0.012, 0.2, 0.1], [s * 0.07, 0.165, 0.175], [s * 0.15, 0.07, 0.172], [s * 0.19, -0.08, 0.12]], 0.045, 0.022, [s * 0.5, 0.3, 1]), color: INK.hair })
    p.push({ g: lock([[s * 0.06, 0.2, 0.08], [s * 0.14, 0.14, 0.13], [s * 0.2, 0.0, 0.1], [s * 0.2, -0.17, 0.05]], 0.05, 0.024, [s, 0.3, 0.6]), color: INK.hair })
  }
  p.push({ g: lock([[0.01, 0.2, 0.12], [0.035, 0.15, 0.2], [0.03, 0.06, 0.215]], 0.018, 0.01, [0, 0, 1], 1, 6), color: INK.hair })
  // 束发：炼气只有布条，筑基起有小冠和玉簪，元婴换高冠
  const top = (g: THREE.BufferGeometry) => g.rotateX(-0.45).translate(0, 0.2, -0.09)
  p.push({ g: top(ball(0.085, 10, 8).scale(1, 1.05, 1).translate(0, 0.045, 0)), color: INK.hair })
  if (tier === 0) p.push({ g: top(tube(0.068, 0.082, 0.05, 10).translate(0, 0.0, 0)), color: PURPLE })
  else {
    const metal = tier >= 2 ? GOLD : '#36434b', h = tier >= 3 ? 0.17 : 0.1
    p.push({ g: top(lathe([[0.088, -0.01], [0.082, 0.03], [0.094, 0.05]], 12)), color: metal })
    p.push({ g: top(plate((s) => { s.moveTo(-0.075, 0); s.quadraticCurveTo(-0.1, h * 0.6, -0.05, h * 0.75); s.lineTo(0, h * 1.35); s.lineTo(0.05, h * 0.75); s.quadraticCurveTo(0.1, h * 0.6, 0.075, 0) }, 0.012, 0.004).rotateX(-0.12).translate(0, 0.02, 0.088)), color: metal, glow: tier >= 2 ? 0.3 : 0 })
    p.push({ g: top(ball(0.02, 6, 5).translate(0, 0.075, 0.105)), color: LINE, glow: 3 })
    p.push({ g: top(tube(0.009, 0.009, 0.36, 6).rotateZ(Math.PI / 2).translate(0, 0.045, 0)), color: metal })
    for (const s of [1, -1]) p.push({ g: top(ball(0.022, 6, 5).translate(s * 0.18, 0.045, 0)), color: INK.jade, glow: 1.4 })
  }
  return build(p)
}
/** 会甩动的长发：高马尾加两缕鬓发 */
function makeHair(tier: number) {
  const p: Part[] = [
    { g: lock([[0, 0.27, -0.13], [0, 0.33, -0.27], [0, 0.17, -0.41], [0, -0.2, -0.42], [0, -0.6, -0.4], [0.02, -1.0, -0.45]], 0.1, 0.065, null, 0.55, 16), color: INK.hair },
    { g: lock([[0.03, 0.26, -0.13], [0.07, 0.29, -0.26], [0.1, 0.1, -0.38], [0.12, -0.25, -0.39], [0.13, -0.72, -0.4]], 0.05, 0.035, null, 0.6, 14), color: '#14151f' },
    { g: lock([[-0.03, 0.26, -0.13], [-0.07, 0.29, -0.26], [-0.1, 0.08, -0.38], [-0.12, -0.3, -0.39], [-0.15, -0.8, -0.42]], 0.05, 0.035, null, 0.6, 14), color: '#14151f' },
  ]
  for (const s of [1, -1]) p.push({ g: lock([[s * 0.17, 0.08, 0.08], [s * 0.205, -0.08, 0.13], [s * 0.2, -0.3, 0.235], [s * 0.185, -0.66, 0.27]], 0.03, 0.018, [s * 0.6, 0, 1], 0.7, 10), color: INK.hair })
  // 发带：两条细绦随马尾飘
  for (const s of [1, -1]) p.push({ g: sweep(new THREE.CatmullRomCurve3([v(s * 0.05, 0.25, -0.17), v(s * 0.13, 0.22, -0.33), v(s * 0.17, -0.1, -0.44), v(s * 0.2, -0.5, -0.46)]).getPoints(12), Array.from({ length: 13 }, () => v(s * 0.3, 0.1, -1)), (k) => 0.02 + k * 0.008, () => 0.004), color: tier === 0 ? PURPLE : LINE, glow: tier === 0 ? 0 : 1.2 })
  return build(p)
}

function makeLeg() {
  return {
    thigh: build([{ g: ball(0.118, 10, 8), color: DEEP }, { g: tube(0.118, 0.088, 0.42, 10).translate(0, -0.21, 0), color: DEEP }, { g: ball(0.088, 10, 8).translate(0, -0.42, 0), color: DEEP }]),
    shin: build([
      { g: lathe([[0.062, -0.4], [0.07, -0.25], [0.094, -0.1], [0.09, 0], [0.098, 0.03]], 10), color: ROBE },
      { g: tube(0.1, 0.1, 0.022, 10).translate(0, 0.02, 0), color: LINE, glow: 0.9 },
      // 云头靴
      { g: ball(0.078, 10, 7).scale(0.92, 0.72, 1.75).translate(0, -0.385, 0.055), color: ROBE },
      { g: tube(0.075, 0.08, 0.03, 10).scale(1, 1, 1.85).translate(0, -0.437, 0.055), color: '#3c474c' },
      { g: cone(0.042, 0.12, 6).rotateX(0.5).translate(0, -0.36, 0.185), color: PURPLE },
    ]),
  }
}

// ───────── 随身异象 ─────────
/** 剑影：平放在 XY 面、剑尖朝 +Y。中脊亮、刃面暗，加色混合 */
function makeGhostSword() {
  const flat = (draw: (s: THREE.Shape) => void, z: number) => { const s = new THREE.Shape(); draw(s); return new THREE.ShapeGeometry(s).translate(0, 0, z) }
  return build([
    { g: flat((s) => { s.moveTo(-0.075, 0.16); s.lineTo(-0.06, 1.02); s.lineTo(0, 1.25); s.lineTo(0.06, 1.02); s.lineTo(0.075, 0.16) }, 0), color: '#0f6c5c' },
    ...[1, -1].map((k) => ({ g: flat((s) => { s.moveTo(k * 0.075, 0.16); s.lineTo(k * 0.06, 1.02); s.lineTo(0, 1.25); s.lineTo(0, 1.21); s.lineTo(k * 0.046, 1.01); s.lineTo(k * 0.06, 0.16) }, 0.001), color: '#4fe0c0' })),
    { g: flat((s) => { s.moveTo(-0.016, 0.16); s.lineTo(0, 1.2); s.lineTo(0.016, 0.16) }, 0.002), color: '#c8fff2' },
    { g: flat((s) => { s.moveTo(-0.17, 0.17); s.quadraticCurveTo(0, 0.08, 0.17, 0.17); s.lineTo(0.11, 0.11); s.quadraticCurveTo(0, 0.05, -0.11, 0.11) }, 0), color: '#d9a441' },
    { g: flat((s) => { s.moveTo(-0.018, -0.12); s.lineTo(-0.018, 0.1); s.lineTo(0.018, 0.1); s.lineTo(0.018, -0.12) }, 0), color: '#1f9c86' },
  ])
}
const arc = (r0: number, r1: number, a0 = 0, a1 = TAU, n = 64) => new THREE.RingGeometry(r0, r1, n, 1, a0, a1 - a0)
/** 光轮外圈（青）：双环、放射纹 */
function makeHaloOuter() {
  const p: Part[] = [{ g: arc(0.93, 0.985), color: '#4fe0c0' }, { g: arc(0.84, 0.855), color: '#2a9c88' }]
  for (let i = 0; i < 24; i++) {
    const big = i % 3 === 0, s = new THREE.Shape(), w = big ? 0.045 : 0.014, r1 = big ? 1.24 : 1.07
    s.moveTo(-w, 1.0); s.lineTo(0, r1); s.lineTo(w, 1.0)
    p.push({ g: new THREE.ShapeGeometry(s).rotateZ((i / 24) * TAU), color: big ? '#4fe0c0' : '#2a9c88' })
  }
  return build(p)
}
/** 光轮内圈（淡金）：断环加八组卦画似的短横，反向转 */
function makeHaloInner() {
  const p: Part[] = [{ g: arc(0.55, 0.585), color: '#e0a83e' }]
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
    const a = (i / 8) * TAU, r = 0.625 + j * 0.06, w = 0.2
    if ((i + j * 3) % 4 === 1) { p.push({ g: arc(r, r + 0.03, a, a + w * 0.7, 3), color: '#c9973a' }, { g: arc(r, r + 0.03, a + w * 1.1, a + w * 1.8, 3), color: '#c9973a' }) }
    else p.push({ g: arc(r, r + 0.03, a, a + w * 1.8, 6), color: '#c9973a' })
  }
  return build(p)
}

/** 灵气飘带：世界坐标里的几条链，前一节拖着后一节走 */
const BANDS = 5, JOINTS = 22, SEGLEN = 0.125
function makeBands() {
  const n = BANDS * JOINTS, g = new THREE.BufferGeometry()
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 6), idx: number[] = []
  for (let k = 0; k < BANDS; k++) for (let j = 0; j < JOINTS; j++) {
    const o = (k * JOINTS + j) * 2
    for (let e = 0; e < 2; e++) uv.set([e, j / (JOINTS - 1), k], (o + e) * 3)
    if (j < JOINTS - 1) idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2)
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  g.setAttribute('aBand', new THREE.BufferAttribute(uv, 3))
  g.setIndex(idx)
  const u = { uTime: shared.time, uAmt: { value: 0 }, uFifth: { value: 0 }, uGlow: { value: 1 } }
  const m = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: 'attribute vec3 aBand; varying vec3 vB; void main(){ vB = aBand; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vB; uniform float uTime, uAmt, uFifth, uGlow;
      void main(){
        float x = abs(vB.x * 2.0 - 1.0), f = vB.y;
        float edge = smoothstep(0.62, 0.86, x);
        float flow = 0.5 + 0.5 * sin(f * 15.0 - uTime * 5.0 + vB.z * 2.1 + x * 1.5);
        vec3 c = mix(vec3(0.03, 0.5, 0.42), vec3(0.16, 0.9, 0.78), flow * 0.6);
        c = mix(c, vec3(0.5, 1.9, 1.6), edge);
        float a = mix(0.62, 1.0, edge) * smoothstep(0.0, 0.05, f) * (1.0 - smoothstep(0.72, 1.0, f));
        a *= uAmt * (vB.z > 3.5 ? uFifth : 1.0);
        if (a < 0.01) discard;
        gl_FragColor = vec4(c * uGlow, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  return { g, m, u, pos, P: Array.from({ length: n }, () => new THREE.Vector3()), init: false }
}

// ───────── 布料着色器 ─────────
/** 位移函数 warp(p) 的收尾：顺便用差分重算法线，布片翻起来明暗才对 */
const APPLY = `
  vec3 wn = normalize(normal), wt = normalize(cross(wn, abs(wn.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), wb = cross(wn, wt);
  vec3 w0 = warp(position);
  vec3 wN = cross(warp(position + wt * 0.012) - w0, warp(position + wb * 0.012) - w0);
  transformed = w0;
  vNormal = normalize(normalMatrix * wN);`

const SKIRT_DECL = `
  attribute vec2 aLoose;
  uniform vec3 uLag, uUp, uLeg[6]; uniform vec4 uSwirl;
  vec2 legAt(int o, float y){
    vec3 h = uLeg[o], k = uLeg[o + 1], f = uLeg[o + 2];
    return y > k.y ? mix(k.xz, h.xz, clamp((y - k.y) / max(h.y - k.y, 0.05), 0.0, 1.0)) : mix(k.xz, f.xz, clamp((k.y - y) / max(k.y - f.y, 0.05), 0.0, 1.0));
  }
  vec3 warp(vec3 p){
    float d = clamp((1.0 - p.y) / 0.82, 0.0, 1.2), w = d * d * (1.35 - 0.35 * d);
    vec2 dir = normalize(p.xz + vec2(0.0001));
    float ph = aLoose.x * 6.283;
    p.xz *= 1.0 + uSwirl.y * w;
    p.y += uSwirl.y * w * 0.35;
    float lag = length(uLag.xz), lead = lag > 0.001 ? dot(dir, uLag.xz / lag) : 0.0;
    p.xz += uLag.xz * w * (0.72 + 0.28 * lead);
    p.y += uLag.y * w * (0.6 + 0.4 * lead);
    // 风：每片相位不同，速度越快抖得越厉害
    p.xz += dir * (sin(uTime * 2.1 + ph) * 0.02 + sin(uTime * 9.0 + ph * 2.0 - d * 4.0 + dir.x * 2.0) * uSwirl.z) * w;
    p.y += sin(uTime * 11.0 + ph + dir.x * 3.0 - d * 5.0) * uSwirl.z * 0.6 * w;
    float a = uSwirl.x * w, s = sin(a), c = cos(a);
    p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x);
    // 腿：沿径向推到腿的圆柱外面，布片就不会被腿穿过
    for (int i = 0; i < 2; i++) {
      vec2 q = p.xz - legAt(i * 3, p.y);
      float R = (0.18 + aLoose.y) * smoothstep(0.08, 0.35, d), lat = q.x * dir.y - q.y * dir.x;
      p.xz += dir * max(0.0, sqrt(max(R * R - lat * lat, 0.0)) - dot(q, dir)) * step(abs(lat), R);
    }
    // 地面：低于地面的部分抬起并向外摊开
    float e = 0.055 + aLoose.y * 0.8 - (dot(p, uUp) + uSwirl.w);
    if (e > 0.0) { p += uUp * e; p.xz += dir * e * 0.7; }
    return p;
  }`
const SLEEVE_DECL = `
  uniform vec3 uSag;
  vec3 warp(vec3 p){
    float w = smoothstep(-0.16, -0.78, p.y);
    p += uSag * w;
    p.x += sin(uTime * 2.4 + p.z * 5.0) * 0.008 * w;
    return p;
  }`
const HAIR_DECL = `
  uniform vec3 uLag; uniform float uWind;
  vec3 warp(vec3 p){
    float w = smoothstep(0.2, -1.0, p.y);
    if (p.z > 0.0) { // 鬓发贴着胸口，只小幅左右摆
      p.x += uLag.x * w * 0.3 + sin(uTime * 2.3 + p.y * 3.0) * 0.012 * w;
      p.z += (max(uLag.z, 0.0) * 0.4 + 0.02 * sin(uTime * 1.9 + p.x * 9.0)) * w;
      return p;
    }
    p.xz += vec2(uLag.x, min(uLag.z, 0.03)) * w * 1.35;
    p.y += uLag.y * w * 1.5;
    p.x += (sin(uTime * 2.0 - p.y * 3.5) * 0.03 + sin(uTime * 8.0 - p.y * 7.0) * uWind) * w;
    p.z -= (sin(uTime * 1.7 - p.y * 3.0) * 0.5 + 0.5) * 0.04 * w;
    return p;
  }`

/** 二阶弹簧：布料的惯性。k 刚度，c 阻尼 */
class Spring {
  x = 0; v = 0
  step(to: number, k: number, c: number, dt: number) { this.v += ((to - this.x) * k - this.v * c) * dt; this.x += this.v * dt; return this.x }
}

function useAssets() {
  return useMemo(() => {
    const tiers = [0, 1, 2, 3]
    const lagU = { value: new THREE.Vector3() }, upU = { value: new THREE.Vector3(0, 1, 0) }, swirlU = { value: new THREE.Vector4() }
    const legU = { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }
    const hairLag = { value: new THREE.Vector3() }, hairWind = { value: 0 }
    const sagR = { value: new THREE.Vector3() }, sagL = { value: new THREE.Vector3() }
    const RIM: V3 = [0.13, 0.32, 0.35]
    const robe = makeCloth({ rim: RIM })
    const skirt = makeCloth({ rim: RIM, vertex: APPLY, extraDecl: SKIRT_DECL, extra: { uLag: lagU, uUp: upU, uSwirl: swirlU, uLeg: legU } })
    const sleeveR = makeCloth({ rim: RIM, vertex: APPLY, extraDecl: SLEEVE_DECL, extra: { uSag: sagR } })
    const sleeveL = makeCloth({ rim: RIM, vertex: APPLY, extraDecl: SLEEVE_DECL, extra: { uSag: sagL } })
    const head = makeCloth({ rim: [0.08, 0.16, 0.2], roughness: 0.55 })
    const hair = makeCloth({ rim: [0.1, 0.2, 0.26], roughness: 0.45, vertex: APPLY, extraDecl: HAIR_DECL, extra: { uLag: hairLag, uWind: hairWind } })
    const ghost = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, opacity: 0.6 })
    return {
      lagU, upU, swirlU, legU, hairLag, hairWind, sagR, sagL,
      robe, skirt, sleeveR, sleeveL, head, hair, cloths: [robe, skirt, sleeveR, sleeveL, head, hair],
      torsoG: tiers.map(makeTorso), skirtG: tiers.map(makeSkirt), headG: tiers.map(makeHead), hairG: tiers.map(makeHair),
      armRG: tiers.map((i) => makeArm(i, 1)), armLG: tiers.map((i) => makeArm(i, -1)), sleeveG: tiers.map(makeSleeve), leg: makeLeg(),
      swordG: makeGhostSword(), swordM: ghost(), haloA: makeHaloOuter(), haloB: makeHaloInner(), haloM: ghost(), haloM2: ghost(),
      coreG: ball(0.06, 14, 10), coreM: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.15, 0.28), toneMapped: false }),
      bands: makeBands(),
    }
  }, [])
}

// useFrame 里用的临时变量，全部预分配
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3()
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler()
const tR: V3 = [0, 0, 0], tL: V3 = [0, 0, 0]
const THIGH = 0.42, SHIN = 0.4, HIP = 0.86
const MAX_SWORDS = 7
const pose = (out: V3, x: number, y: number, z: number) => { out[0] = x; out[1] = y; out[2] = z }

export default function Player() {
  const root = useRef<THREE.Group>(null!)
  const body = useRef<THREE.Group>(null!)
  const head = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const armL = useRef<THREE.Group>(null!)
  const legR = useRef<THREE.Group>(null!)
  const legL = useRef<THREE.Group>(null!)
  const shinR = useRef<THREE.Mesh>(null!)
  const shinL = useRef<THREE.Mesh>(null!)
  const props = useRef<Partial<Record<WeaponId, THREE.Group>>>({})
  const fangL = useRef<THREE.Group>(null!)
  const clawsL = useRef<THREE.Group>(null!)
  const clawsR = useRef<THREE.Group>(null!)
  const handMark = useRef<THREE.Object3D>(null!)
  const handMarkL = useRef<THREE.Object3D>(null!)
  const whip = useRef<THREE.InstancedMesh>(null!)
  const light = useRef<THREE.PointLight>(null!)
  const torsoM = useRef<THREE.Mesh>(null!), skirtM = useRef<THREE.Mesh>(null!), headM = useRef<THREE.Mesh>(null!), hairM = useRef<THREE.Mesh>(null!)
  const armRM = useRef<THREE.Mesh>(null!), armLM = useRef<THREE.Mesh>(null!), slRM = useRef<THREE.Mesh>(null!), slLM = useRef<THREE.Mesh>(null!)
  const aura = useRef<THREE.Group>(null!), swords = useRef<THREE.InstancedMesh>(null!), halo = useRef<THREE.Group>(null!), haloA = useRef<THREE.Mesh>(null!), haloB = useRef<THREE.Mesh>(null!), core = useRef<THREE.Mesh>(null!)
  const bandM = useRef<THREE.Mesh>(null!)

  const st = useRef({
    twist: 0, crouch: 0, pitch: 0, aR: [...REST_R] as V3, aL: [...REST_L] as V3, vis: 1, legR: 0, legL: 0, tier: -1,
    // 布料：上一帧的位置和朝向、各方向的弹簧
    px: 0, pz: 0, yaw: 0, tw: 0, fresh: true,
    sx: new Spring(), sz: new Spring(), sy: new Spring(), turn: new Spring(), swirl: new Spring(), flare: new Spring(),
    hR: { p: new THREE.Vector3(), x: new Spring(), y: new Spring(), z: new Spring() }, hL: { p: new THREE.Vector3(), x: new Spring(), y: new Spring(), z: new Spring() },
    bands: 0, fifth: 0, sword: 0, big: 0, halo: 0,
  })
  const X = useAssets()
  const A = useArmory()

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

    // ── 目标姿态（同 v1）──
    let tw = 0, cr = 0, pitch = 0
    const walkAmp = Math.max(Math.min(1, p.moveSpd / 6), p.stepAmp)
    const w = Math.sin(p.walk * 1.6) * p.gait
    pose(tR, REST_R[0] + w * 0.55 * walkAmp, REST_R[1], REST_R[2]); pose(tL, REST_L[0] - w * 0.55 * walkAmp, REST_L[1], REST_L[2])
    pitch = 0.12 * walkAmp * p.gait
    let lungL = -w * 0.8 * walkAmp, lungR = w * 0.8 * walkAmp
    let spinYaw = 0, spinning = false

    if (p.atkActive) {
      const def = WEAPONS[p.weapon].combo[p.atkStep]
      const a = ANIMS[def.anim]
      const tt = p.atkT
      let from: Key, to: Key, k: number
      if (tt < def.hitAt) {
        const u = tt / def.hitAt
        if (u < 0.45) { from = REST; to = a.wind; k = ease(u / 0.45) }
        else { from = a.wind; to = a.hit; k = Math.pow((u - 0.45) / 0.55, 0.6) }
      } else { from = a.hit; to = a.end; k = ease(Math.min(1, (tt - def.hitAt) / (def.dur - def.hitAt))) }
      for (let i = 0; i < 3; i++) { tR[i] = lerp(from.R[i], to.R[i], k); tL[i] = lerp(from.L[i], to.L[i], k) }
      tw = lerp(from.tw, to.tw, k); cr = lerp(from.cr, to.cr, k); pitch = lerp(from.pitch, to.pitch, k)
      if (a.spin) { spinning = true; spinYaw = -TAU * ease(Math.min(1, tt / def.dur)) }
      lungL = 0.5; lungR = -0.4
    }
    if (p.devourT >= 0) {
      const f = Math.sin(t * 40) * 0.08
      pose(tR, -1.5 + f, 0, 0.35); pose(tL, -1.5 - f, 0, -0.35); pitch = 0.25; cr = 0.1
    }
    if (p.novaT >= 0) { cr = 0.5; pose(tR, 0.3, 0, -1.2); pose(tL, 0.3, 0, 1.2); pitch = 0.3 }
    if (p.dashT > 0) { pitch = 0.6; pose(tR, 1.0, 0, -0.3); pose(tL, 1.0, 0, 0.3) }
    if (p.hurtT > 0) pitch -= 0.25

    const L = 28
    for (let i = 0; i < 3; i++) { s.aR[i] = damp(s.aR[i], tR[i], L, dt); s.aL[i] = damp(s.aL[i], tL[i], L, dt) }
    s.twist = spinning ? tw + spinYaw : dampAngle(s.twist, tw, L, dt)
    s.crouch = damp(s.crouch, cr, 18, dt)
    s.pitch = damp(s.pitch, pitch, 14, dt)

    const breathe = Math.sin(t * 2.4) * 0.02
    body.current.rotation.set(s.pitch, s.twist, p.lean)
    body.current.position.x = Math.sin(p.lean) * HIP // 从胯部侧倾，不和腿错开
    body.current.position.y = -s.crouch * 0.5 + breathe + Math.abs(Math.sin(p.walk * 1.6)) * 0.06 * walkAmp
    armR.current.rotation.set(s.aR[0], s.aR[1], s.aR[2])
    armL.current.rotation.set(s.aL[0], s.aL[1], s.aL[2])
    s.legR = damp(s.legR, lungR, 20, dt)
    s.legL = damp(s.legL, lungL, 20, dt)
    head.current.rotation.x = p.devourT >= 0 ? 0.4 : -s.pitch * 0.4

    // ── 境界外观：换整套几何体，绘制次数不变 ──
    const tier = clamp(p.evolve, 0, 3)
    if (tier !== s.tier) {
      // 境界只在开新局时下降：直接清零，不把上一局的飘带和光轮带过来
      if (tier < s.tier) s.bands = s.fifth = s.sword = s.big = s.halo = 0
      s.tier = tier
      torsoM.current.geometry = X.torsoG[tier]; skirtM.current.geometry = X.skirtG[tier]; headM.current.geometry = X.headG[tier]; hairM.current.geometry = X.hairG[tier]
      armRM.current.geometry = X.armRG[tier]; armLM.current.geometry = X.armLG[tier]; slRM.current.geometry = slLM.current.geometry = X.sleeveG[tier]
    }

    // ── 惯性：把这一帧的位移转到角色自己的朝向里，布料往反方向甩 ──
    const size = Math.max(0.5, p.size)
    let dx = p.x - s.px, dz = p.z - s.pz
    const jump = s.fresh || dx * dx + dz * dz > 25 // 开局、重置位置时不甩
    if (jump) dx = dz = 0
    const inv = dt > 1e-4 ? 1 / dt / size : 0, cy = Math.cos(p.face), sy = Math.sin(p.face)
    const vx = (dx * cy - dz * sy) * inv, vz = (dx * sy + dz * cy) * inv, sp = Math.hypot(vx, vz)
    const dyaw = jump ? 0 : angleDiff(s.yaw, p.face)
    const yawV = jump ? 0 : (dyaw + s.twist - s.tw) * (dt > 1e-4 ? 1 / dt : 0)
    s.px = p.x; s.pz = p.z; s.yaw = p.face; s.tw = s.twist; s.fresh = false
    // 速度到偏移：跑动约 0.3，冲刺封顶
    const lagK = sp > 0.01 ? Math.min(0.62, sp * 0.042) / sp : 0
    const ct = Math.cos(s.twist), sn = Math.sin(s.twist)
    s.sx.step(-vx * lagK, 130, 13, dt); s.sz.step(-vz * lagK, 130, 13, dt)
    s.sy.step(Math.min(0.4, Math.max(0, sp - 5) * 0.022), 110, 14, dt)
    s.turn.step(clamp(-yawV * 0.075, -0.75, 0.75), 95, 11, dt)
    s.swirl.step(clamp(dyaw * (dt > 1e-4 ? 1 / dt : 0) * 0.22, -1.7, 1.7), 60, 12, dt)
    s.flare.step(Math.min(0.42, Math.abs(yawV) * 0.022) + (p.novaT >= 0 ? 0.4 : 0), 90, 12, dt)
    const lx = s.sx.x * ct - s.sz.x * sn, lz = s.sx.x * sn + s.sz.x * ct // 身体扭转后的局部方向
    X.lagU.value.set(lx, s.sy.x, lz)
    X.swirlU.value.set(s.turn.x, s.flare.x, Math.min(0.05, 0.004 + sp * 0.0032), body.current.position.y)
    X.hairLag.value.set(lx + s.turn.x * -0.45, s.sy.x + s.flare.x * 0.3, lz)
    X.hairWind.value = Math.min(0.05, sp * 0.004)
    X.upU.value.set(sn * Math.sin(s.pitch), Math.cos(s.pitch), -ct * Math.sin(s.pitch)) // 世界的「上」在身体坐标里的方向

    // ── 腿：胯跟着身体前倾下蹲，脚的前后和高低同 v1，两段骨骼求解膝盖 ──
    body.current.updateMatrix()
    _m.copy(body.current.matrix).invert()
    const hy = HIP * Math.cos(s.pitch) + body.current.position.y, hz = HIP * Math.sin(s.pitch)
    // 腿跟着移动方向，和上身分开转
    const hip = angleDiff(p.face, p.hip), hc = Math.cos(hip), hs = Math.sin(hip)
    for (let i = 0; i < 2; i++) {
      const leg = i === 0 ? legR.current : legL.current, shin = i === 0 ? shinR.current : shinL.current, ang = i === 0 ? s.legR : s.legL
      const x = i === 0 ? -0.15 : 0.15, fy = HIP - (HIP - 0.075) * Math.cos(ang), fz = -HIP * Math.sin(ang)
      const ddy = fy - hy, ddz = fz - hz, D = clamp(Math.hypot(ddy, ddz), 0.25, THIGH + SHIN - 0.002)
      const down = Math.atan2(-ddz, -ddy)
      const th = down - Math.acos(clamp((THIGH * THIGH + D * D - SHIN * SHIN) / (2 * THIGH * D), -1, 1))
      const bend = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - D * D) / (2 * THIGH * SHIN), -1, 1))
      const hx = x * hc, hz1 = hz - x * hs
      leg.position.set(hx, hy, hz1); leg.rotation.set(th, hip, 0, 'YXZ'); shin.rotation.x = bend
      const ky = hy - Math.cos(th) * THIGH, kf = -Math.sin(th) * THIGH, ff1 = kf - Math.sin(th + bend) * SHIN
      X.legU.value[i * 3].set(hx, hy, hz1).applyMatrix4(_m)
      X.legU.value[i * 3 + 1].set(hx + kf * hs, ky, hz1 + kf * hc).applyMatrix4(_m)
      X.legU.value[i * 3 + 2].set(hx + ff1 * hs, ky - Math.cos(th + bend) * SHIN, hz1 + ff1 * hc).applyMatrix4(_m)
    }

    // ── 法宝（同 v1）──
    const Wp = p.weapon
    const grow = (1 + (world.owned.claw ?? 0) * 0.05) * (p.formT > 0 ? 1 - p.formT * 3 : 1)
    for (let i = 0; i < HELD.length; i++) {
      const id = HELD[i], g = props.current[id]
      if (!g) continue
      g.visible = Wp === id && !(id === 'scythe' && p.boomerangOut)
      g.scale.setScalar(id === 'blade' ? grow : 0.6 * grow)
    }
    fangL.current.visible = Wp === 'fangs'
    fangL.current.scale.setScalar(0.6 * grow)
    clawsR.current.visible = clawsL.current.visible = Wp === 'claw'
    root.current.updateMatrixWorld()
    whip.current.visible = Wp === 'whip' && !p.dead
    if (whip.current.visible) {
      _v.setFromMatrixPosition(handMark.current.matrixWorld)
      root.current.worldToLocal(_v)
      writeWhip(whip.current, _v.x, _v.y, _v.z, p, p.atkActive ? WEAPONS.whip.combo[p.atkStep] : null, t)
    }

    // ── 宽袖：重力加手的惯性，换到手臂坐标里。沿手臂方向不动，免得盖住手 ──
    for (let i = 0; i < 2; i++) {
      const h = i === 0 ? s.hR : s.hL, mark = i === 0 ? handMark.current : handMarkL.current, sag = i === 0 ? X.sagR.value : X.sagL.value
      _v.setFromMatrixPosition(mark.matrixWorld)
      _a.copy(_v).sub(h.p).multiplyScalar(jump ? 0 : inv)
      h.p.copy(_v)
      const l = _a.length(), q = l > 0.01 ? Math.min(0.17, l * 0.016) / l : 0
      _a.multiplyScalar(-q)
      _b.set(h.x.step(_a.x, 160, 15, dt), h.y.step(_a.y, 160, 15, dt) - 0.17, h.z.step(_a.z, 160, 15, dt))
      _q.setFromRotationMatrix(_m.extractRotation(mark.matrixWorld)).invert()
      _b.applyQuaternion(_q)
      sag.set(_b.x, clamp(_b.y, -0.02, 0.1), _b.z)
    }

    // ── 发光：随灵力和心跳，受伤闪一下、噬灵时变亮 ──
    const pulse = 1 + 0.4 * Math.max(0, Math.sin(t * 7.5)) ** 8
    const boost = (0.35 + (p.blood / 100) * 1.4) * pulse + (p.hurtT > 0 ? 2.5 : 0) + (p.devourT >= 0 ? 1.6 : 0)
    for (let i = 0; i < X.cloths.length; i++) { X.cloths[i].u.glow.value = boost * (p.evolve > 0 ? 0.4 : 0.7); X.cloths[i].u.flash.value = p.hurtT > 0 ? Math.min(1, p.hurtT * 4) * 0.2 : 0 }
    light.current.intensity = (3 + p.blood * 0.08) * pulse * p.size * s.vis * s.vis
    light.current.distance = 9 * p.size

    // ── 剑影和背光轮：境界到了才淡入。背对镜头时放得更平，俯视也看得见 ──
    s.bands = damp(s.bands, tier >= 1 ? 1 : 0, 3, dt); s.fifth = damp(s.fifth, tier >= 2 ? 1 : 0, 3, dt)
    s.sword = damp(s.sword, tier >= 2 ? 1 : 0, 4, dt); s.big = damp(s.big, tier >= 3 ? 1 : 0, 4, dt); s.halo = damp(s.halo, tier >= 3 ? 1 : 0, 3, dt)
    const cx = shared.camPos.value.x - p.x, cz = shared.camPos.value.z - p.z, cl = Math.hypot(cx, cz) || 1
    const facing = (sy * cx + cy * cz) / cl
    // 元婴面朝镜头时，剑影和光轮正好挡在身后敌人前面，压暗一些
    const veil = Math.max(0, facing) * s.big, dim = 1 - 0.55 * veil
    const au = aura.current
    au.position.set(s.sx.x * 0.5, 1.5 + breathe * 2 - s.crouch * 0.4 + s.sy.x * 0.3, -0.42 + Math.sin(s.pitch) * 1.2 + s.sz.x * 0.5)
    au.rotation.set(-0.85 + facing * 0.35 + s.pitch * 0.5, 0, s.turn.x * 0.25)
    au.visible = s.sword > 0.02
    if (au.visible) {
      const n = tier >= 3 || s.big > 0.5 ? 7 : 5, sm = swords.current
      for (let i = 0; i < n; i++) {
        const o = i - (n - 1) / 2, a = -o * lerp(0.44, 0.36, s.big) + Math.sin(t * 0.9 + i * 1.3) * 0.03
        const r = lerp(0.28, 0.5, s.big) + Math.sin(t * 1.7 + i * 1.9) * 0.05 + (1 - s.sword) * -0.3
        _q.setFromEuler(_e.set(0, 0, a))
        _v.set(-Math.sin(a) * r, Math.cos(a) * r, -0.02 * Math.abs(o))
        const k = lerp(1.08, 1.25, s.big) * (1 - Math.abs(o) * 0.05) * s.sword
        sm.setMatrixAt(i, _m.compose(_v, _q, _s.set(k * 1.15, k, k)))
      }
      sm.count = n
      sm.instanceMatrix.needsUpdate = true
      X.swordM.opacity = 0.55 * s.sword * dim
      core.current.scale.setScalar(s.sword * (1 + 0.08 * Math.sin(t * 3)) * lerp(1, 1.25, s.big))
      halo.current.visible = s.halo > 0.02
      halo.current.scale.setScalar(0.25 + 0.75 * s.halo)
      haloA.current.rotation.z = t * 0.25; haloB.current.rotation.z = -t * 0.4
      X.haloM.opacity = 0.55 * s.halo * dim; X.haloM2.opacity = 0.7 * s.halo * dim
    }

    // ── 灵气飘带 ──
    const B = X.bands
    bandM.current.visible = s.bands > 0.02 && root.current.visible
    if (bandM.current.visible) {
      const sc = p.size * s.vis, reset = jump || !B.init
      B.init = true
      B.u.uAmt.value = s.bands * (1 - 0.4 * veil); B.u.uFifth.value = s.fifth; B.u.uGlow.value = 0.62 + Math.min(0.8, boost * 0.2)
      _n.copy(shared.camPos.value).sub(root.current.position).normalize()
      // 转身：整条先跟着转过去，再按离身体的远近落后一个角度，越往梢越落后，甩成弧线
      const rc = Math.cos(dyaw), rs = Math.sin(dyaw)
      // 往背后方向退时，梢部追不上会折回来叠成一团，所以先让整条跟着平移一部分
      const step = Math.hypot(dx, dz), back = step > 1e-5 ? (Math.max(0, -(dx * sy + dz * cy)) / step) * 0.75 : 0
      const mid = 1 - Math.exp(-30 * dt)
      for (let k = 0; k < BANDS; k++) {
        const side = k === 4 ? 0 : k % 2 === 0 ? 1 : -1, wide = k < 2 ? 0 : 1
        const ang = side * (wide ? 1.12 : 0.5), sa = Math.sin(ang), ca = Math.cos(ang)
        // 整条先转完、移完，再逐节平滑：下面取中点要用到后一节，它不能还停在上一帧的朝向
        if (!reset) for (let j = 1; j < JOINTS; j++) {
          const P = B.P[k * JOINTS + j], ox = P.x - p.x, oz = P.z - p.z
          P.x = p.x + ox * rc + oz * rs + dx * back; P.z = p.z + oz * rc - ox * rs + dz * back
        }
        for (let j = 0; j < JOINTS; j++) {
          const f = j / (JOINTS - 1), i = k * JOINTS + j, P = B.P[i]
          // 静止时的样子：从背心散开，先扬起再垂下，整条带子有行波
          const wave = Math.sin(t * 2.6 + k * 1.7 - f * 6.5) * (0.04 + f * 0.24), out = f * (wide ? 2.0 : 1.7)
          _v.set(sa * (0.1 + out) + ca * wave, (wide ? 1.3 : 1.46) + (wide ? 0.55 : 1.25) * f - (wide ? 1.1 : 1.35) * f * f + Math.sin(t * 2.1 + k * 2.3 - f * 5.0) * 0.2 * f, -0.26 - ca * out * 0.8 + sa * wave)
          if (j === 0) { _v.applyMatrix4(body.current.matrixWorld); P.copy(_v); continue }
          const la = -s.swirl.x * f, lc = Math.cos(la), ls = Math.sin(la), rx = _v.x
          _v.x = rx * lc + _v.z * ls; _v.z = _v.z * lc - rx * ls
          _v.applyMatrix4(root.current.matrixWorld)
          if (reset) P.copy(_v)
          else {
            P.lerp(_v, 1 - Math.exp(-lerp(13, 3.2, f) * dt))
            // 往前后两节的中点靠一点，急转身时不会揉成一团
            if (j < JOINTS - 1) P.lerp(_a.copy(B.P[i - 1]).add(B.P[i + 1]).multiplyScalar(0.5), mid)
          }
          // 和前一节保持距离，冲刺时整条就被拉直
          _a.copy(P).sub(B.P[i - 1])
          const l = _a.length() || 1e-4, want = clamp(l, SEGLEN * 0.8 * sc, SEGLEN * sc)
          P.copy(B.P[i - 1]).addScaledVector(_a, want / l)
          if (P.y < 0.12) P.y = 0.12
        }
        for (let j = 0; j < JOINTS; j++) {
          const f = j / (JOINTS - 1), i = k * JOINTS + j
          _a.copy(B.P[Math.min(i + 1, k * JOINTS + JOINTS - 1)]).sub(B.P[Math.max(i - 1, k * JOINTS)])
          const tws = t * 1.4 + k * 2 - f * 4 // 布面大致朝镜头，但来回拧一拧，才像丝带
          _c.set(_n.x + Math.sin(tws) * 0.75, _n.y, _n.z + Math.cos(tws) * 0.75)
          _b.crossVectors(_a, _c).normalize().multiplyScalar(0.1 * sc * (0.35 + 0.65 * Math.sin(Math.min(1, f * 2.2) * Math.PI * 0.5)) * (1 - f * f * 0.55))
          const P = B.P[i], o = i * 6
          B.pos[o] = P.x - _b.x; B.pos[o + 1] = P.y - _b.y; B.pos[o + 2] = P.z - _b.z
          B.pos[o + 3] = P.x + _b.x; B.pos[o + 4] = P.y + _b.y; B.pos[o + 5] = P.z + _b.z
        }
      }
      B.g.attributes.position.needsUpdate = true
    } else B.init = false
  }, -1)

  return (
    <>
      <group ref={root}>
        <pointLight ref={light} color="#4fe0c0" intensity={10} distance={9} decay={1.6} position={[0, 3.4, 0.8]} />
        <group ref={body}>
          <mesh ref={torsoM} material={X.robe.m} geometry={X.torsoG[0]} />
          <mesh ref={skirtM} material={X.skirt.m} geometry={X.skirtG[0]} frustumCulled={false} />
          <group ref={head} position={[0, 1.82, 0.04]}>
            <mesh ref={headM} material={X.head.m} geometry={X.headG[0]} />
            <mesh ref={hairM} material={X.hair.m} geometry={X.hairG[0]} frustumCulled={false} />
          </group>
          {/* 右臂（真实右侧 = -X） */}
          <group ref={armR} position={[-0.46, 1.5, 0]}>
            <mesh ref={armRM} material={X.robe.m} geometry={X.armRG[0]} />
            <mesh ref={slRM} material={X.sleeveR.m} geometry={X.sleeveG[0]} frustumCulled={false} />
            <group ref={clawsR} position={[0, -0.92, 0]}><Relic id="claw" A={A} side={1} /></group>
            <group position={[0, -0.82, 0]}>
              {HELD.map((id) => (
                <group key={id} ref={(g) => { if (g) props.current[id] = g }} visible={false}><Relic id={id} A={A} side={1} /></group>
              ))}
              <object3D ref={handMark} />
            </group>
          </group>
          {/* 左臂 */}
          <group ref={armL} position={[0.46, 1.5, 0]}>
            <mesh ref={armLM} material={X.robe.m} geometry={X.armLG[0]} />
            <mesh ref={slLM} material={X.sleeveL.m} geometry={X.sleeveG[0]} frustumCulled={false} />
            <group ref={fangL} position={[0, -0.82, 0]} visible={false}><Relic id="fangs" A={A} side={-1} /></group>
            <group ref={clawsL} position={[0, -0.92, 0]}><Relic id="claw" A={A} side={-1} /></group>
            <object3D ref={handMarkL} position={[0, -0.82, 0]} />
          </group>
        </group>
        <instancedMesh ref={whip} args={[A.whipGeo, A.whipMat, WHIP_SEGS]} frustumCulled={false} visible={false} />
        <group ref={legR}><mesh material={X.robe.m} geometry={X.leg.thigh} /><mesh ref={shinR} position={[0, -THIGH, 0]} material={X.robe.m} geometry={X.leg.shin} /></group>
        <group ref={legL}><mesh material={X.robe.m} geometry={X.leg.thigh} /><mesh ref={shinL} position={[0, -THIGH, 0]} material={X.robe.m} geometry={X.leg.shin} /></group>
        {/* 剑影、金丹、背光轮：漂在背后，不跟着扭腰 */}
        <group ref={aura} visible={false}>
          <instancedMesh ref={swords} args={[X.swordG, X.swordM, MAX_SWORDS]} frustumCulled={false} />
          <mesh ref={core} geometry={X.coreG} material={X.coreM} />
          <group ref={halo} position={[0, 0, -0.06]}>
            <mesh ref={haloA} geometry={X.haloA} material={X.haloM} />
            <mesh ref={haloB} geometry={X.haloB} material={X.haloM2} />
          </group>
        </group>
      </group>
      {/* 飘带顶点直接写世界坐标，放在根节点外面 */}
      <mesh ref={bandM} geometry={X.bands.g} material={X.bands.m} frustumCulled={false} visible={false} />
    </>
  )
}
