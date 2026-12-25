// 首领「镇魔金身 · 初相」：三头六臂的护宗法相，只有前面两条手臂会动。
// 姿态数值、判定时机、手臂支点照抄 v1/Boss.tsx；腿改成按脚的落点反算膝盖（IK），
// 身体怎么俯仰、下沉，大腿根都跟着胯走，不会断开，跪地时膝盖和脚也能贴住地面。
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { world } from '../../game/world'
import { damp } from '../../game/math'
import { ball, box, build, cone, lathe, makeCloth, panel, plate, ring as torus, tube, type Part, type V3 } from './kit'
import { LOOKS } from './looks'

// 最大分量为 1，只表示色相；发光件都用 GOLD 上色，转赤金时整体乘 RED_GOLD / GOLD
const GOLD = new THREE.Color(1, 0.48, 0.09)
const RED_GOLD = new THREE.Color(1, 0.2, 0.04)
const TINT_RED = new THREE.Color(RED_GOLD.r / GOLD.r, RED_GOLD.g / GOLD.g, RED_GOLD.b / GOLD.b)
const WHITE = new THREE.Color(1, 1, 1)
const BODY_RED = new THREE.Color(0.72, 0.22, 0.17)

const C = { gold: '#9c5f12', pale: '#cc9236', bronze: '#4a270b', dark: '#1d0e06', cloth: '#4a0f0a', clothDeep: '#240807', silk: '#6e1a0a' } as const
/** glow 填负数 = 金属：材质里换成假的环境反射，而不是自发光 */
const M = -1

// ───────────────────────── 形状小工具 ─────────────────────────
const UP = new THREE.Vector3(0, 1, 0)
/** 镶边用的细环：截面 4 边就够，省三角形 */
const ring = (r: number, t: number, seg = 20) => torus(r, t, seg, 4)
/** 从 a 到 b 的一段肢体，pts = [半径, 0~1 的位置] */
function limb(a: V3, b: V3, pts: [number, number][], seg = 10) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length()
  const g = lathe(pts.map(([r, k]) => [r, k * len] as [number, number]), seg)
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(...a)
}
/** 火舌：根部在原点，尖朝 +Y，略向 +X 卷 */
const flame = (h: number, w: number, depth = 0.02) => plate((s) => {
  s.moveTo(-w, 0)
  s.bezierCurveTo(-w * 1.5, h * 0.5, w * 0.1, h * 0.55, w * 0.35, h)
  s.bezierCurveTo(w * 0.6, h * 0.62, w * 1.6, h * 0.42, w, 0)
}, depth, 0, 3)
/** 花瓣：根部在原点，尖朝 +Y */
const petal = (h: number, w: number, depth = 0.03) => plate((s) => {
  s.moveTo(-w * 0.55, 0)
  s.bezierCurveTo(-w * 1.25, h * 0.45, -w * 0.5, h * 0.75, 0, h)
  s.bezierCurveTo(w * 0.5, h * 0.75, w * 1.25, h * 0.45, w * 0.55, 0)
}, depth, 0, 3)

/** 沿曲线的飘带，正反两面。返回几何体和每个顶点的摆动权重（根部 0，末端 1） */
function sash(pts: V3[], width: number, side: V3, n = 14) {
  const cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
  const pos: number[] = [], idx: number[] = [], sd = new THREE.Vector3(...side), p = new THREE.Vector3(), t = new THREE.Vector3(), nn = new THREE.Vector3(), w = new THREE.Vector3()
  for (const f of [0, 1]) for (let i = 0; i <= n; i++) {
    const k = i / n
    cv.getPoint(k, p); cv.getTangent(k, t)
    nn.crossVectors(t, sd).normalize(); w.crossVectors(nn, t).normalize()
    const hw = width * (0.55 + 0.6 * k) * (i === n ? 0.35 : 1) * 0.5
    p.addScaledVector(nn, f ? -0.008 : 0.008)
    pos.push(p.x - w.x * hw, p.y - w.y * hw, p.z - w.z * hw, p.x + w.x * hw, p.y + w.y * hw, p.z + w.z * hw)
  }
  for (const f of [0, 1]) for (let i = 0; i < n; i++) {
    const a = f * (n + 1) * 2 + i * 2, b = a + 1, c = a + 2, d = a + 3
    if (f) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}
const withWeight = (g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number) => {
  const p = g.attributes.position, w = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) w[i] = Math.min(1, Math.max(0, f(p.getX(i), p.getY(i), p.getZ(i))))
  g.setAttribute('aW', new THREE.BufferAttribute(w, 1))
  return g
}

// ───────────────────────── 几何体 ─────────────────────────
/** 一张脸，中心在原点，朝 +Z，高约 0.54 */
function face(main: boolean): Part[] {
  const g = ball(1, main ? 20 : 14, main ? 13 : 10), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const bump = (bx: number, by: number, s: number) => z > 0 ? Math.exp(-((Math.abs(x) - bx) ** 2 + (y - by) ** 2) / (s * s)) : 0
    // 眉弓、眼窝、颧骨、下巴；下颌收窄
    const k = 1 + 0.07 * bump(0.3, 0.3, 0.2) - 0.09 * bump(0.36, 0.06, 0.17) + 0.05 * bump(0.5, -0.2, 0.2) + 0.09 * bump(0, -0.78, 0.25)
    const jaw = 1 - 0.24 * Math.max(0, -y) ** 1.4
    p.setXYZ(i, x * 0.205 * k * jaw, y * 0.26 * k, z * 0.215 * k)
  }
  g.computeVertexNormals()
  const parts: Part[] = [
    { g, color: C.pale, glow: M },
    { g: cone(0.042, 0.15, 4).rotateY(Math.PI / 4).scale(1, 1, 1.15).translate(0, -0.02, 0.215), color: C.pale, glow: M },
    { g: ball(0.05, 8, 5).scale(1.05, 0.26, 0.4).translate(0, -0.128, 0.198), color: C.bronze },
    { g: ball(0.034, 6, 4).scale(1.2, 0.42, 0.5).translate(0, -0.15, 0.194), color: C.gold, glow: M },
  ]
  for (const s of [-1, 1]) {
    parts.push(
      { g: ball(0.052, 8, 5).scale(1, 0.3, 0.35).rotateZ(s * 0.26).translate(s * 0.082, 0.018, 0.186), color: GOLD, glow: main ? 2.6 : 1.8 },
      { g: limb([s * 0.018, 0.05, 0.222], [s * 0.155, 0.112, 0.165], [[0.008, 0], [0.02, 0.4], [0.006, 1]], 5), color: C.dark },
    )
  }
  if (main) parts.push({ g: ball(0.03, 6, 6).scale(0.55, 1.35, 0.5).translate(0, 0.125, 0.2), color: GOLD, glow: 3 })
  return parts
}

/** 头：以脖子根 (0, 2.02, 0) 为原点。正面主脸，两侧各一张 */
function headGeo() {
  const parts: Part[] = [{ g: tube(0.115, 0.15, 0.22, 10).translate(0, 0.03, 0), color: C.gold, glow: M }]
  for (const f of face(true)) { f.g.translate(0, 0.31, 0.06); parts.push(f) }
  for (const s of [-1, 1]) for (const f of face(false)) {
    f.g.scale(0.88, 0.9, 0.88).translate(0, 0, 0.09).rotateY(s * 1.85).translate(s * 0.05, 0.3, -0.03)
    parts.push(f)
  }
  // 头发、髻、宝冠
  parts.push(
    { g: ball(0.262, 12, 6).scale(1.06, 0.62, 0.95).translate(0, 0.45, -0.03), color: C.dark },
    { g: ball(0.23, 10, 7).scale(1, 1.25, 0.72).translate(0, 0.27, -0.13), color: C.dark },
    { g: limb([0, 0.2, -0.24], [0, -0.16, -0.3], [[0.13, 0], [0.12, 0.4], [0.07, 0.8], [0, 1]], 8), color: C.dark },
    { g: ring(0.105, 0.02, 12).rotateX(Math.PI / 2 + 0.2).translate(0, -0.03, -0.275), color: C.pale, glow: M },
    { g: ring(0.262, 0.028, 20).rotateX(Math.PI / 2).scale(1.08, 1, 1).translate(0, 0.475, -0.01), color: C.gold, glow: M },
    { g: lathe([[0.15, 0.56], [0.165, 0.62], [0.12, 0.68], [0.125, 0.71], [0.06, 0.78], [0, 0.79]], 10), color: C.dark },
    { g: ring(0.13, 0.02, 14).rotateX(Math.PI / 2).translate(0, 0.68, 0), color: C.pale, glow: M },
    { g: ball(0.05, 8, 5).scale(1, 1.5, 1).translate(0, 0.84, 0), color: GOLD, glow: 2.2 },
  )
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, big = i % 3 === 0, h = big ? 0.27 : 0.18
    parts.push({ g: petal(h, big ? 0.095 : 0.075, 0.018).rotateX(0.2).translate(0, 0.47, 0.27).rotateY(a).scale(1.08, 1, 1), color: big ? C.pale : C.gold, glow: M })
    if (big) parts.push({ g: ball(0.026, 6, 4).translate(0, 0.565, 0.31).rotateY(a).scale(1.08, 1, 1), color: GOLD, glow: 2.2 })
  }
  // 三张脸之间垂一缕鬓发和珠串，遮住接缝
  for (const s of [-1, 1]) {
    parts.push({ g: limb([s * 0.2, 0.47, 0.13], [s * 0.185, 0.07, 0.1], [[0.06, 0], [0.07, 0.35], [0.06, 0.7], [0, 1]], 8), color: C.dark })
    parts.push({ g: ring(0.066, 0.014, 10).rotateX(Math.PI / 2).translate(s * 0.192, 0.3, 0.115), color: C.pale, glow: M })
    for (let i = 0; i < 4; i++) parts.push({ g: ball(0.026 - i * 0.002, 6, 4).translate(s * 0.245, 0.25 - i * 0.05, 0.165), color: i === 3 ? GOLD : C.pale, glow: i === 3 ? 1.6 : M })
  }
  return build(parts)
}

function torsoGeo() {
  const parts: Part[] = [
    // 收腰的躯干，前后压扁
    { g: lathe([[0.31, 0.93], [0.335, 1.04], [0.31, 1.16], [0.35, 1.34], [0.45, 1.54], [0.52, 1.72], [0.5, 1.85], [0.36, 1.95], [0.18, 2.03], [0.13, 2.1]], 16).scale(1, 1, 0.68), color: C.gold, glow: M },
    // 璎珞项圈：两层
    { g: lathe([[0.465, 1.835], [0.474, 1.87], [0.33, 1.985], [0.19, 2.055]], 16).scale(1, 1, 0.8), color: C.bronze, glow: M },
    { g: ring(0.488, 0.024, 20).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, 1.855, 0), color: C.pale, glow: M },
    { g: ring(0.32, 0.016, 20).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, 1.99, 0), color: GOLD, glow: 1.3 },
    // 法轮底座：贴在胸口，法轮飘出去时露出来的是这个暗盘
    { g: tube(0.235, 0.26, 0.1, 20).rotateX(Math.PI / 2).translate(0, 1.6, 0.355), color: C.bronze, glow: M },
    { g: ring(0.24, 0.022, 20).translate(0, 1.6, 0.4), color: C.pale, glow: M },
    // 腰带
    { g: tube(0.345, 0.36, 0.15, 16, true).scale(1, 1, 0.74).translate(0, 1.05, 0), color: C.cloth },
    { g: ring(0.36, 0.026, 16).rotateX(Math.PI / 2).scale(1, 1, 0.76).translate(0, 1.13, 0), color: C.pale, glow: M },
    { g: ring(0.375, 0.03, 16).rotateX(Math.PI / 2).scale(1, 1, 0.76).translate(0, 0.98, 0), color: C.pale, glow: M },
    { g: tube(0.13, 0.15, 0.08, 8).rotateX(Math.PI / 2).translate(0, 1.05, 0.29), color: C.gold, glow: M },
    { g: ball(0.06, 8, 5).scale(1, 1, 0.6).translate(0, 1.05, 0.335), color: GOLD, glow: 1.8 },
    // 背心护甲：背光插在它上面
    { g: lathe([[0.27, 0], [0.26, 0.05], [0.2, 0.09], [0, 0.1]], 8).rotateX(-Math.PI / 2).translate(0, 1.62, -0.3), color: C.bronze, glow: M },
    { g: ring(0.262, 0.024, 8).rotateZ(Math.PI / 8).translate(0, 1.62, -0.32), color: C.pale, glow: M },
    { g: ring(0.12, 0.022, 12).translate(0, 1.62, -0.4), color: C.gold, glow: M },
    { g: ball(0.05, 8, 5).scale(1, 1, 0.6).translate(0, 1.62, -0.405), color: GOLD, glow: 1.2 },
  ]
  for (const s of [-1, 1]) {
    parts.push(
      { g: ball(0.25, 10, 7).scale(1.02, 0.74, 0.48).rotateZ(s * 0.18).translate(s * 0.235, 1.7, 0.265), color: C.gold, glow: M },
      { g: limb([s * 0.5, 1.9, -0.03], [s * 0.06, 2.09, -0.03], [[0.11, 0], [0.12, 0.5], [0.08, 1]], 8), color: C.gold, glow: M },
      { g: ball(0.27, 10, 6).scale(0.8, 1.15, 0.5).translate(s * 0.24, 1.6, -0.24), color: C.gold, glow: M },
      { g: tube(0.075, 0.09, 0.05, 8).rotateX(Math.PI / 2).rotateY(s * 1.15).translate(s * 0.33, 1.05, 0.13), color: C.gold, glow: M },
    )
    for (let i = 0; i < 3; i++) parts.push({ g: ball(0.085, 8, 5).scale(1.05, 0.62, 0.5).translate(s * 0.088, 1.185 + i * 0.105, 0.205 + i * 0.022), color: C.gold, glow: M })
    // 斜挂的珠串：肩 → 法轮 → 胯
    for (let i = 0; i < 6; i++) {
      const k = i / 5
      parts.push({ g: ball(i % 3 === 2 ? 0.034 : 0.024, 6, 4).translate(s * (0.2 + 0.13 * k), 1.42 - 0.3 * k - Math.sin(k * Math.PI) * 0.03, 0.31 - 0.1 * k), color: i % 3 === 2 ? GOLD : C.pale, glow: i % 3 === 2 ? 1.5 : M })
    }
  }
  return build(parts)
}

/** 上臂（以肩为原点，到肘 y=-0.65）。肩甲做成朝外的圆盘，手臂绕 X 转多少都不会翻过来 */
function upperArmGeo(s: number) {
  const out = (g: THREE.BufferGeometry) => g.rotateZ(-s * Math.PI / 2)
  const parts: Part[] = [
    { g: ball(0.215, 10, 8).rotateY(Math.PI / 10).translate(0, -0.02, 0), color: C.gold, glow: M },
    { g: limb([0, -0.02, 0], [0, -0.65, 0], [[0.17, 0], [0.19, 0.3], [0.17, 0.55], [0.13, 0.85], [0.125, 1]], 10), color: C.gold, glow: M },
    { g: ball(0.146, 10, 7).rotateY(Math.PI / 10).translate(0, -0.65, 0), color: C.bronze, glow: M },
    { g: tube(0.185, 0.175, 0.1, 12, true).translate(0, -0.42, 0), color: C.bronze, glow: M },
    { g: ring(0.187, 0.016, 12).rotateX(Math.PI / 2).translate(0, -0.42, 0), color: GOLD, glow: 1.0 },
    { g: out(lathe([[0.3, -0.09], [0.335, -0.05], [0.325, 0.04], [0.27, 0.13], [0.17, 0.19], [0, 0.215]], 16)).translate(s * 0.06, 0, 0), color: C.bronze, glow: M },
    { g: out(ring(0.332, 0.026, 16).rotateX(Math.PI / 2)).translate(s * 0.01, 0, 0), color: C.pale, glow: M },
    { g: out(lathe([[0.13, 0], [0.11, 0.05], [0, 0.07]], 12)).translate(s * 0.255, 0, 0), color: C.pale, glow: M },
    { g: ball(0.055, 8, 5).scale(0.7, 1, 1).translate(s * 0.325, 0, 0), color: GOLD, glow: 1.2 },
  ]
  // 莲瓣贴着肩甲往外铺，瓣尖略微翘出边沿
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    parts.push({ g: petal(0.27, 0.098, 0.05).rotateX(-0.72).translate(0, 0.13, 0.283).rotateZ(a).rotateY(s * Math.PI / 2), color: C.gold, glow: M })
  }
  return build(parts)
}

/** 前臂（以肘为原点，手在 y=-0.7）。右手握拳抓杵，左手握拳绕念珠 */
function foreArmGeo(right: boolean) {
  const parts: Part[] = [
    { g: limb([0, 0, 0], [0, -0.6, 0], [[0.115, 0], [0.145, 0.25], [0.125, 0.6], [0.09, 1]], 10), color: C.gold, glow: M },
    { g: limb([0, -0.24, 0], [0, -0.58, 0], [[0.155, 0], [0.15, 0.05], [0.115, 0.95], [0.13, 1]], 10), color: C.bronze, glow: M },
    { g: ring(0.155, 0.02, 12).rotateX(Math.PI / 2).translate(0, -0.25, 0), color: C.pale, glow: M },
    { g: ring(0.125, 0.02, 12).rotateX(Math.PI / 2).translate(0, -0.575, 0), color: C.pale, glow: M },
    { g: ring(0.138, 0.011, 12).rotateX(Math.PI / 2).translate(0, -0.41, 0), color: GOLD, glow: 1.0 },
    { g: ball(0.105, 8, 5).scale(1, 1, 1.05).translate(0, -0.68, 0), color: C.gold, glow: M },
  ]
  for (let i = 0; i < 4; i++) parts.push({ g: ring(0.075, 0.034, 8).translate(0, -0.7, -0.09 + i * 0.06), color: C.gold, glow: M })
  if (!right) for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = i % 5 === 0
    parts.push({ g: ball(r ? 0.042 : 0.034, 6, 4).translate(Math.sin(a) * 0.135, -0.545 - Math.cos(a) * 0.045, Math.cos(a) * 0.135), color: r ? GOLD : C.bronze, glow: r ? 1.2 : M })
  }
  return build(parts)
}

/** 金刚杵：握持点在原点，沿 +Z，杵头到 z=1.4，和 v1 的锤头同一位置 */
function vajraGeo() {
  const parts: Part[] = [
    { g: tube(0.05, 0.05, 0.95, 8).translate(0, 0.23, 0), color: C.bronze, glow: M },
    { g: lathe([[0.05, 0.5], [0.13, 0.56], [0.16, 0.62], [0.1, 0.68], [0.17, 0.74], [0.12, 0.8], [0.05, 0.84]], 12), color: C.gold, glow: M },
    { g: lathe([[0.045, -0.3], [0.09, -0.26], [0.09, -0.2], [0.045, -0.16]], 10), color: C.gold, glow: M },
    { g: lathe([[0.05, 0.76], [0.11, 0.9], [0.135, 1.0], [0.1, 1.16], [0.035, 1.34], [0, 1.42]], 8), color: GOLD, glow: 1.3 },
  ]
  for (const y of [0.22, 0.34, 0.46]) parts.push({ g: ring(0.056, 0.014, 10).rotateX(Math.PI / 2).translate(0, y, 0), color: C.pale, glow: M })
  const claw = () => plate((c) => {
    c.moveTo(0.06, 0.72); c.bezierCurveTo(0.24, 0.74, 0.36, 0.98, 0.21, 1.2); c.quadraticCurveTo(0.13, 1.32, 0.03, 1.4)
    c.quadraticCurveTo(0.09, 1.24, 0.14, 1.12); c.bezierCurveTo(0.22, 0.96, 0.16, 0.86, 0.06, 0.82)
  }, 0.05, 0.016, 4)
  const cs = new THREE.CatmullRomCurve3([[0.05, -0.26], [0.11, -0.32], [0.1, -0.42], [0.01, -0.5]].map(([r, y]) => new THREE.Vector3(r, y, 0)))
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    parts.push({ g: claw().rotateY(a), color: i % 2 ? C.pale : C.gold, glow: M })
    parts.push({ g: petal(0.15, 0.06, 0.016).rotateX(0.55).translate(0, 0.68, 0.14).rotateY(a + 0.5), color: C.gold, glow: M })
    if (i % 2 === 0) parts.push({ g: new THREE.TubeGeometry(cs, 6, 0.024, 4).rotateY(a), color: C.pale, glow: M })
  }
  const g = build(parts)
  return g.rotateX(Math.PI / 2)
}

/** 背后一侧的两条手臂，以 (s*0.4, 1.78, -0.24) 为原点。右：剑、钟；左：火珠、结印 */
const BACK: V3 = [0.4, 1.78, -0.24]
function backArmsGeo(s: number) {
  const parts: Part[] = []
  const arm = (el: V3, ha: V3) => {
    const mid = (k: number): V3 => [el[0] + (ha[0] - el[0]) * k, el[1] + (ha[1] - el[1]) * k, el[2] + (ha[2] - el[2]) * k]
    parts.push(
      { g: limb([0, 0, 0], el, [[0.13, 0], [0.145, 0.35], [0.12, 0.7], [0.1, 1]], 9), color: C.gold, glow: M },
      { g: ball(0.105, 8, 5).translate(...el), color: C.gold, glow: M },
      { g: limb(el, ha, [[0.095, 0], [0.115, 0.3], [0.09, 0.7], [0.065, 1]], 9), color: C.gold, glow: M },
      { g: limb(mid(0.68), mid(0.94), [[0.11, 0], [0.105, 0.1], [0.09, 0.9], [0.1, 1]], 9), color: C.bronze, glow: M },
      { g: limb([el[0] * 0.55, el[1] * 0.55, el[2] * 0.55], [el[0] * 0.7, el[1] * 0.7, el[2] * 0.7], [[0.13, 0], [0.155, 0.5], [0.13, 1]], 9), color: C.pale, glow: M },
      { g: ball(0.085, 8, 5).translate(...ha), color: C.gold, glow: M },
    )
  }
  const e1: V3 = [s * 0.5, 0.2, -0.2], h1: V3 = [s * 0.72, 0.72, -0.08]
  const e2: V3 = [s * 0.55, -0.3, -0.18], h2: V3 = [s * 0.93, 0.08, 0.06]
  arm(e1, h1); arm(e2, h2)
  const at = (list: Part[], p: V3, rz = 0) => { for (const q of list) { q.g.rotateZ(rz).translate(...p); parts.push(q) } }
  const fist = (): Part[] => [-0.045, 0, 0.045].map((y) => ({ g: ring(0.055, 0.028, 6).rotateX(Math.PI / 2).translate(0, y, 0), color: C.gold, glow: M }))
  if (s < 0) {
    // 法剑：剑尖朝上，微微向外
    at([
      ...fist(),
      { g: tube(0.028, 0.028, 0.26, 6).translate(0, 0.01, 0), color: C.dark },
      { g: ball(0.045, 6, 4).translate(0, -0.14, 0), color: C.pale, glow: M },
      { g: box(0.24, 0.045, 0.07).translate(0, 0.14, 0), color: C.pale, glow: M },
      { g: tube(0.05, 0.062, 0.5, 4).rotateY(Math.PI / 4).scale(1, 1, 0.4).translate(0, 0.41, 0), color: GOLD, glow: 0.7 },
      { g: cone(0.05, 0.13, 4).rotateY(Math.PI / 4).scale(1, 1, 0.4).translate(0, 0.725, 0), color: GOLD, glow: 0.7 },
    ], h1, 0.22)
    // 山门钟
    at([
      ...fist(),
      { g: ring(0.05, 0.016, 10).translate(0, -0.1, 0), color: C.bronze, glow: M },
      { g: lathe([[0.17, -0.45], [0.175, -0.42], [0.14, -0.36], [0.125, -0.24], [0.09, -0.16], [0, -0.14]], 14), color: C.pale, glow: M },
      { g: lathe([[0, -0.4], [0.15, -0.43]], 12), color: C.dark },
      { g: ring(0.136, 0.012, 12).rotateX(Math.PI / 2).translate(0, -0.33, 0), color: GOLD, glow: 1.0 },
      { g: ball(0.035, 6, 4).translate(0, -0.46, 0), color: GOLD, glow: 1.0 },
    ], h2)
  } else {
    // 掌托火珠
    const pearl: Part[] = [
      { g: lathe([[0.03, 0.04], [0.12, 0.08], [0.14, 0.12], [0.1, 0.11], [0, 0.1]], 10), color: C.gold, glow: M },
      { g: ball(0.105, 10, 8).translate(0, 0.21, 0), color: GOLD, glow: 1.3 },
    ]
    for (let i = 0; i < 5; i++) pearl.push({ g: flame(0.26 - (i % 2) * 0.07, 0.035).translate(0, 0.12, 0.11).rotateY((i / 5) * Math.PI * 2), color: GOLD, glow: 0.65 })
    at(pearl, h1)
    // 结印：两指竖起，指尖一圈小光轮
    at([
      { g: box(0.13, 0.14, 0.055).translate(0, 0.08, 0), color: C.gold, glow: M },
      { g: tube(0.018, 0.024, 0.2, 6).translate(-0.024, 0.24, 0), color: C.gold, glow: M },
      { g: tube(0.018, 0.024, 0.21, 6).translate(0.024, 0.245, 0), color: C.gold, glow: M },
      { g: ring(0.036, 0.018, 8).translate(0.05, 0.1, 0.05), color: C.gold, glow: M },
      { g: ring(0.15, 0.013, 20).translate(0, 0.33, 0), color: GOLD, glow: 1.0 },
      { g: ring(0.105, 0.008, 12).translate(0, 0.33, 0), color: GOLD, glow: 1.0 },
    ], h2)
  }
  return build(parts)
}

/** 头后背光：圆环镂空，不挡后面的地面；火舌朝一个方向卷，转起来像在烧 */
function haloGeo() {
  const parts: Part[] = [
    { g: ring(0.6, 0.032, 32), color: C.pale, glow: M },
    { g: ring(0.665, 0.018, 32), color: GOLD, glow: 1.0 },
    { g: ring(0.37, 0.014, 28), color: GOLD, glow: 0.9 },
  ]
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, big = i % 2 === 0
    parts.push({ g: flame(big ? 0.23 : 0.14, big ? 0.05 : 0.036).translate(0, 0.67, 0).rotateZ(a), color: GOLD, glow: big ? 0.62 : 0.5 })
    parts.push({ g: petal(big ? 0.21 : 0.12, big ? 0.026 : 0.016, 0.012).translate(0, 0.38, 0).rotateZ(a), color: big ? C.pale : C.gold, glow: M })
  }
  return build(parts)
}

/** 胸口法轮：自己转 */
function wheelGeo() {
  const parts: Part[] = [
    { g: ring(0.165, 0.026, 20), color: GOLD, glow: 1.3 },
    { g: ball(0.062, 10, 8).scale(1, 1, 0.6), color: GOLD, glow: 2.6 },
  ]
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    parts.push({ g: box(0.02, 0.12, 0.022).translate(0, 0.105, 0).rotateZ(a), color: GOLD, glow: 1.1 })
    parts.push({ g: flame(0.07, 0.024, 0.014).translate(0, 0.18, 0).rotateZ(a), color: GOLD, glow: 0.9 })
  }
  return build(parts)
}

/** 战裙：以胯 (0, 0.95, 0) 为原点。前后左右分片，两条腿正前方留开衩，抬腿、跪地时从那里出来 */
function skirtGeo() {
  const parts: Part[] = []
  const cut = (a0: number, a1: number, y1: number, r1: number, seg: number, color: string) => {
    parts.push({ g: panel({ y0: 0.12, y1, r0: 0.35, r1, a0, a1, seg, rows: 3, flat: 0.86, bulge: 0.03 }), color })
    const k = 0.84, y = 0.12 + (y1 - 0.12) * k
    parts.push({ g: panel({ y0: y, y1: y1 - 0.012, r0: 0.35 + (r1 - 0.35) * k + 0.036, r1: r1 + 0.026, a0, a1, seg, rows: 1, flat: 0.86, thick: 0.07 }), color: C.gold, glow: M })
  }
  cut(2.0, Math.PI * 2 - 2.0, -0.6, 0.6, 9, C.cloth)
  cut(-0.3, 0.3, -0.66, 0.5, 4, C.cloth)
  parts.push({ g: petal(0.26, 0.07, 0.016).rotateX(Math.PI).translate(0, -0.02, 0).rotateX(-0.24).translate(0, 0, 0.37), color: GOLD, glow: 0.9 })
  for (const s of [-1, 1]) {
    const lo = s > 0 ? 1.05 : -2.1, hi = s > 0 ? 2.1 : -1.05
    cut(lo, hi, -0.5, 0.58, 5, C.clothDeep)
    // 三层甲片
    for (let i = 0; i < 3; i++) {
      const y = 0.06 - i * 0.14
      parts.push({ g: panel({ y0: y, y1: y - 0.17, r0: 0.4 + i * 0.055, r1: 0.47 + i * 0.055, a0: lo + 0.06, a1: hi - 0.06, seg: 5, rows: 1, flat: 0.86, thick: 0.03 }), color: i % 2 ? C.bronze : C.gold, glow: M })
    }
  }
  return withWeight(build(parts), (_x, y) => (0.02 - y) / 0.62)
}

/** 两条披帛：从肩后垂下，向后飘 */
function sashGeo() {
  const parts: Part[] = []
  for (const s of [-1, 1]) {
    parts.push({ g: sash([[s * 0.36, 1.95, -0.26], [s * 0.6, 1.72, -0.5], [s * 0.74, 1.3, -0.58], [s * 0.7, 0.85, -0.66], [s * 0.86, 0.42, -0.84]], 0.2, [s, 0, 0.5], 14), color: C.silk })
    parts.push({ g: sash([[s * 0.2, 1.05, -0.27], [s * 0.3, 0.82, -0.52], [s * 0.36, 0.5, -0.62], [s * 0.46, 0.24, -0.86]], 0.14, [1, 0, 0], 11), color: C.silk })
  }
  return withWeight(build(parts), (_x, y) => (1.7 - y) / 1.4)
}

/** 把弧形甲片的中间往下拉成尖角（整片一起拉，镶边才等宽） */
const point = (g: THREE.BufferGeometry) => {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - 0.085 * Math.max(0, 1 - Math.abs(Math.atan2(p.getX(i), p.getZ(i))) / 1.15))
  g.computeVertexNormals()
  return g
}

const L1 = 0.44, L2 = 0.43, ANKLE = 0.115
/** 大腿：以胯为原点，膝在 y=-L1 */
const thighGeo = () => build([
  { g: limb([0, 0.03, 0], [0, -L1, 0], [[0.15, 0], [0.19, 0.18], [0.175, 0.55], [0.135, 1]], 8), color: C.clothDeep },
  // 两层尖角腿甲，镶亮边
  ...[0, 1].flatMap((i): Part[] => {
    const y = -0.17 - i * 0.12, r = 0.222 - i * 0.016
    return [
      { g: point(panel({ y0: i ? -0.12 : 0.02, y1: y, r0: r - 0.012, r1: r, a0: -1.15, a1: 1.15, seg: 8, rows: 1, thick: 0.03 })), color: i ? C.bronze : C.gold, glow: M },
      { g: point(panel({ y0: y + 0.022, y1: y - 0.012, r0: r + 0.008, r1: r + 0.01, a0: -1.17, a1: 1.17, seg: 8, rows: 1, thick: 0.045 })), color: C.pale, glow: M },
    ]
  }),
  { g: ball(0.135, 10, 7).translate(0, -L1, 0), color: C.bronze, glow: M },
])
/** 小腿：以膝为原点，踝在 y=-L2。云纹护膝 + 胫甲 */
const shinGeo = () => build([
  { g: limb([0, 0, 0], [0, -L2, 0], [[0.125, 0], [0.15, 0.3], [0.12, 0.7], [0.1, 1]], 8), color: C.clothDeep },
  { g: panel({ y0: -0.08, y1: -0.4, r0: 0.17, r1: 0.135, a0: -1.7, a1: 1.7, seg: 7, rows: 2, thick: 0.03, bulge: 0.012 }), color: C.gold, glow: M },
  { g: lathe([[0.12, 0], [0.105, 0.04], [0.05, 0.075], [0, 0.08]], 8).rotateX(Math.PI / 2).translate(0, 0.01, 0.09), color: C.pale, glow: M },
  { g: petal(0.17, 0.07, 0.02).rotateX(0.15).translate(0, 0.02, 0.145), color: C.gold, glow: M },
  { g: ring(0.145, 0.022, 14).rotateX(Math.PI / 2).translate(0, -0.39, 0), color: C.pale, glow: M },
])
/** 云头靴：以踝为原点，靴底在 y=-ANKLE，靴尖翘起 */
const footGeo = () => {
  const side = plate((s) => {
    s.moveTo(-0.17, 0); s.lineTo(0.3, 0); s.quadraticCurveTo(0.4, 0.02, 0.43, 0.13)
    s.quadraticCurveTo(0.34, 0.11, 0.24, 0.13); s.quadraticCurveTo(0.1, 0.18, 0.08, 0.24); s.lineTo(-0.13, 0.24); s.quadraticCurveTo(-0.2, 0.12, -0.17, 0)
  }, 0.2, 0.03, 3).rotateY(-Math.PI / 2).translate(0, -ANKLE + 0.03, 0)
  return build([
    { g: side, color: C.cloth },
    { g: box(0.3, 0.045, 0.40).translate(0, -ANKLE + 0.0225, 0.07), color: C.bronze, glow: M },
    { g: ring(0.055, 0.03, 12).rotateY(Math.PI / 2).scale(1.7, 1, 1).translate(0, 0.03, 0.4), color: C.pale, glow: M },
    { g: ball(0.1, 8, 5).scale(1.15, 0.5, 1.3).translate(0, 0.03, 0.2), color: C.gold, glow: M },
  ])
}

/** 光束两段合成一个几何体：胸口斜射到地面，再沿地面扫过。粗细、起止点和 v1 一样 */
function beamGeo(r: number, seg: number) {
  const pts: V3[] = [[0, 1.6, 0.4], [0, 0.15, 2.4], [0, 0.15, 10]]
  return mergeGeometries([0, 1].map((i) => limb(pts[i], pts[i + 1], [[r, 0], [r, 1]], seg)))!
}

// ───────────────────────── 材质 ─────────────────────────
/**
 * 在 kit 的材质上加两样：
 * 1. 假环境反射：没有环境贴图，metalness 高了会发黑，这里按反射方向自己算天、地平线、地面三段明暗；
 * 2. 赤金裂纹：按模型坐标做的胞格边缘，uCrack 从 0 到 1 亮起来。
 */
function makeGold(uCrack: THREE.IUniform, o: { vertex?: string; decl?: string; extra?: Record<string, THREE.IUniform> } = {}) {
  const c = makeCloth({
    roughness: 0.55, metalness: 0, rim: [0.3, 0.17, 0.05], rimPower: 3, ambient: 0.1,
    extra: { uCrack, ...o.extra },
    extraDecl: `varying float vMetal; varying vec3 vOP; ${o.decl ?? ''}`,
    vertex: `vMetal = max(-aGlow, 0.0); vGlow = max(aGlow, 0.0); vOP = position; ${o.vertex ?? ''}`,
  })
  const prev = c.m.onBeforeCompile.bind(c.m), key = c.m.customProgramCacheKey()
  c.m.onBeforeCompile = (sh, r) => {
    prev(sh, r)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vMetal; varying vec3 vOP; uniform float uTime, uCrack;
        vec3 bHash(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
        float bCrack(vec3 p) {
          vec3 n = floor(p), f = fract(p); float a = 8.0, b = 8.0;
          for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec3 g = vec3(float(i), float(j), float(k)); vec3 d = g + bHash(n + g) - f; float l = dot(d, d);
            if (l < a) { b = a; a = l; } else if (l < b) b = l;
          }
          return sqrt(b) - sqrt(a);
        }`)
      .replace('#include <lights_physical_fragment>', `
        {
          vec3 bN = normalize(normal), bV = normalize(vViewPosition);
          vec3 bR = inverseTransformDirection(reflect(-bV, bN), viewMatrix);
          float h = bR.y;
          float env = 0.1 + 0.85 * smoothstep(-0.25, 0.08, h) * (1.0 - smoothstep(0.12, 0.5, h)) + 0.75 * smoothstep(0.6, 0.98, h);
          float spec = pow(max(dot(bR, normalize(vec3(-0.45, 0.75, 0.5))), 0.0), 26.0);
          vec3 gcol = baseCol * uBody;
          diffuseColor.rgb *= mix(1.0, 0.34, vMetal) * (1.0 - 0.92 * smoothstep(0.0, 0.3, vGlow));
          totalEmissiveRadiance += vMetal * (1.0 - uFlash) * (gcol * env * 1.25 + (gcol + vec3(0.12, 0.07, 0.02)) * spec * 1.6);
          if (uCrack > 0.01 && vGlow < 0.5) {
            float e = bCrack(vOP * 3.4 + sin(vOP.yzx * 9.0) * 0.12);
            float area = smoothstep(-0.35, 0.5, sin(vOP.x * 4.1 + 1.0) * sin(vOP.y * 3.7) + sin(vOP.z * 5.3 + vOP.y * 2.0) * 0.5);
            float w = 0.5 + 0.5 * sin(vOP.y * 5.0 + vOP.x * 3.0 - uTime * 2.2);
            float line = (1.0 - smoothstep(0.01, 0.035 + 0.025 * w, e)) * area;
            float halo = (1.0 - smoothstep(0.0, 0.26, e)) * area;
            totalEmissiveRadiance += vec3(1.0, 0.2, 0.04) * uCrack * mix(0.15, 1.0, vMetal) * (line * (0.9 + 0.8 * w) + halo * 0.12);
          }
        }
        #include <lights_physical_fragment>`)
  }
  c.m.customProgramCacheKey = () => 'boss-' + key
  return c
}

// ───────────────────────── 两段骨骼反算 ─────────────────────────
const _ik = { a: 0, b: 0, ky: 0, kz: 0 }
/**
 * 在 YZ 平面里，从 (y0,z0) 够到 (y1,z1)。sign=1 关节朝前（膝），-1 关节朝后（肘）。
 * 结果写进 _ik：a / b = 两段各自的绝对 rotation.x，ky / kz = 关节位置。
 */
function ik(y0: number, z0: number, y1: number, z1: number, l1: number, l2: number, sign: number) {
  const dy = y0 - y1, dz = z1 - z0
  const d = Math.min(Math.max(Math.hypot(dy, dz), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.0005)
  const p = Math.atan2(dz, dy) + sign * Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
  _ik.ky = y0 - Math.cos(p) * l1; _ik.kz = z0 + Math.sin(p) * l1
  _ik.a = -p; _ik.b = -Math.atan2(z1 - _ik.kz, _ik.ky - y1)
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
/** 角度沿近的一边插值 */
const lerpA = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k

const UPPER = 0.65, FORE = 0.7

export default function Boss() {
  const root = useRef<THREE.Group>(null!), body = useRef<THREE.Group>(null!), head = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!), armL = useRef<THREE.Group>(null!)
  const foreR = useRef<THREE.Group>(null!), foreL = useRef<THREE.Group>(null!)
  const vajra = useRef<THREE.Group>(null!), vajraMesh = useRef<THREE.Mesh>(null!)
  const backR = useRef<THREE.Group>(null!), backL = useRef<THREE.Group>(null!)
  const halo = useRef<THREE.Group>(null!), haloSpin = useRef<THREE.Mesh>(null!), wheel = useRef<THREE.Mesh>(null!)
  const skirt = useRef<THREE.Group>(null!), beam = useRef<THREE.Group>(null!)
  const thighs = useRef<THREE.InstancedMesh>(null!), shins = useRef<THREE.InstancedMesh>(null!), feet = useRef<THREE.InstancedMesh>(null!)
  const st = useRef({ aR: 0, aL: 0, pitch: 0, kneel: 0, sink: 0, bow: 0, both: 0, lunge: 0, wrist: -0.3, spread: 0, out: 0, spin: 0, spinV: 0.5, red: 0, lag: 0, air: 0, glow: 1, fl: 0, flCd: 0, last: 0 })

  const geo = useMemo(() => ({
    torso: torsoGeo(), head: headGeo(), upR: upperArmGeo(-1), upL: upperArmGeo(1), foR: foreArmGeo(true), foL: foreArmGeo(false), vajra: vajraGeo(),
    backR: backArmsGeo(-1), backL: backArmsGeo(1), halo: haloGeo(), wheel: wheelGeo(), skirt: skirtGeo(), sash: sashGeo(),
    thigh: thighGeo(), shin: shinGeo(), foot: footGeo(), beam: beamGeo(0.2, 10), core: beamGeo(0.06, 6),
  }), [])
  /** 平时会被视锥裁剪的网格，预热那两帧要暂时关掉裁剪 */
  const culled = useMemo<THREE.Object3D[]>(() => [], [])
  useLayoutEffect(() => { culled.length = 0; root.current.traverse((o) => { if (o.frustumCulled) culled.push(o) }) }, [culled])
  const mat = useMemo(() => {
    const crack = { value: 0 }, noCrack = { value: 0 }
    const uLag = { value: 0 }, uKneel = { value: 0 }, uAir = { value: 0 }
    const clothOpt = {
      extra: { uLag, uKneel, uAir }, decl: 'attribute float aW; uniform float uLag, uKneel, uAir;',
      // 摆动：待机轻飘，跑动时往后拖，下落时往上翻，跪地时裙摆铺开、缩短，不扎进地里
      vertex: `{
        float k = aW * aW;
        transformed.x += sin(uTime * 2.1 + position.y * 5.0 + position.z * 3.0) * 0.045 * k * (1.0 + uLag);
        transformed.z += (sin(uTime * 2.7 + position.x * 4.0 + position.y * 4.0) * 0.05 * (1.0 + uLag) - uLag * 0.3) * k;
        transformed.y += (uAir * 0.55 + uLag * 0.1) * k;
        transformed.xz *= 1.0 + aW * (0.16 * uKneel + 0.25 * uAir);
      }`,
    }
    const body = makeGold(crack), cloth = makeGold(noCrack, clothOpt), halo = makeGold(noCrack), wheel = makeGold(noCrack)
    return {
      crack, uLag, uKneel, uAir, body, cloth, halo, wheel, all: [body, cloth, halo, wheel],
      // 地面本来就亮，叠加混合会把金色冲成白的，所以外层用普通混合盖住地面
      beam: new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false }),
      core: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6), toneMapped: false }),
    }
  }, [])

  // 预热：挂载后的头两帧把整个首领连光束放到地底很远处真实画一遍，着色器提前编译好。
  // 不然第一次登场正好落地时会卡几帧。画完恢复原来的裁剪设置
  const warm = useRef(0)
  useFrame((_, rdt) => {
    const b = world.boss
    if (warm.current < 3) {
      const on = warm.current++ < 2 && !b.active
      if (on) { root.current.position.set(0, -200, 0); root.current.visible = beam.current.visible = true }
      for (const o of culled) o.frustumCulled = !on
      if (on) return
      beam.current.visible = false
    }
    root.current.visible = b.active
    if (!b.active) return
    const dt = Math.min(rdt, 1 / 20)
    const s = st.current
    const t = world.time
    if (b.state === 'intro' && b.t < 0.2) { s.red = 0; s.kneel = 0; s.both = 0; s.fl = 0 }
    root.current.position.set(b.x, b.y - s.sink, b.z)
    root.current.rotation.y = b.yaw
    const devoured = b.state === 'devoured'
    const down = devoured || b.state === 'execute'
    const shrink = devoured ? Math.max(0.05, 1 - (b.devourT / 2.6) * 0.85) : 1
    root.current.scale.setScalar(b.scale * shrink * (devoured ? 1 + Math.sin(t * 50) * 0.03 : 1))

    // 姿态：aR / aL / pitch / kneel 的数值和 v1 相同，后面几个是附加动作
    const w = Math.sin(b.walk * 2), cw = Math.cos(b.walk * 2)
    const walkAmp = Math.min(1, b.moveSpd / 3)
    let aR = w * 0.35 * walkAmp, aL = -w * 0.35 * walkAmp, pitch = 0, kneel = 0
    let bow = -0.1, both = 0, lunge = 0, wrist = -0.3, spread = 0, out = 0, spinV = 0.5, glow = 1
    switch (b.state) {
      case 'slamWind': aR = -3.0 * b.attackAnim; aL = -2.6 * b.attackAnim; pitch = -0.15 * b.attackAnim; lunge = -0.3; wrist = 0; spread = 0.25; spinV = 2; break
      case 'recover': if (b.lastAtk === 'slam') { aR = -0.9; aL = -0.8; pitch = 0.4; lunge = 1; wrist = 0; bow = 0.1 } break
      case 'beamWind': case 'beam': pitch = -0.1; aR = -0.4; aL = -0.4; out = 1; wrist = 0.3; spinV = b.state === 'beam' ? 9 : 5; spread = 0.12; glow = 1.25; break
      case 'missiles': aR = -1.2; aL = -1.2; pitch = -0.2; spread = 0.3; spinV = 4; break
      case 'chargeWind': pitch = 0.45 * b.attackAnim; aR = 0.6; aL = 0.6; bow = -0.3; lunge = 0.5; spread = -0.2; spinV = 2; break
      case 'charge': pitch = 0.55; aR = 0.8; aL = 0.8; bow = -0.4; spread = -0.3; spinV = 5; break
      case 'stun': kneel = 1; pitch = 0.5; aR = 0.3; aL = 0.4; bow = 0.3 + Math.sin(t * 2.4) * 0.05; spread = -0.35; spinV = 0.12; break
      case 'execute': case 'devoured': kneel = 1; pitch = 0.75; aR = 0.1; aL = 0.2; bow = 0.4; both = 1; spread = -0.5; spinV = 0.1; glow = 0.75; break
      case 'summon': case 'rage': aR = -2.6 + Math.sin(t * 20) * 0.1; aL = -2.6 - Math.sin(t * 20) * 0.1; pitch = -0.3; bow = -0.15; spread = 0.4 + Math.sin(t * 20) * 0.03; spinV = 7; glow = 1.2 + Math.sin(t * 24) * 0.25; break
    }
    s.aR = damp(s.aR, aR, 12, dt); s.aL = damp(s.aL, aL, 12, dt)
    s.pitch = damp(s.pitch, pitch, 8, dt); s.kneel = damp(s.kneel, kneel, 6, dt)
    s.both = damp(s.both, both, 6, dt); s.bow = damp(s.bow, bow, 7, dt); s.lunge = damp(s.lunge, lunge, 12, dt)
    s.wrist = damp(s.wrist, wrist, 10, dt); s.spread = damp(s.spread, spread, 6, dt); s.out = damp(s.out, out, 9, dt)
    s.spinV = damp(s.spinV, spinV, 4, dt); s.spin += s.spinV * dt; s.glow = damp(s.glow, glow, 10, dt)
    s.lag = damp(s.lag, Math.min(1.6, b.moveSpd / 7), 4, dt)
    s.air = damp(s.air, b.state === 'intro' && b.y > 0.5 ? 1 : 0, 7, dt)
    s.sink = devoured ? b.devourT * 0.6 : 0 // 由吞噬进度算，暂停时不会继续下沉

    // 身体：v1 是绕脚底俯仰。站着时完全照旧（砸地时杵头停在离地约 4 米，也和 v1 一样）；
    // 跪下时改成绕胯俯仰，胯留在脚的正上方，否则整个上身会探出去压住玩家
    const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), k = s.kneel
    const by = -k * 0.45 + k * 0.95 * (1 - cp) - s.both * 0.1 * k - Math.abs(cw) * 0.025 * walkAmp
    const bz = -k * 0.95 * sp
    body.current.rotation.x = s.pitch
    body.current.position.set(0, by, bz)
    head.current.rotation.x = s.bow
    const hipY = by + 0.95 * cp, hipZ = bz + 0.95 * sp

    // 两条能动的手臂。跪地时右手拄杵、左拳撑地；夺元时双手都撑在地上，杵横放
    const shY = by + 1.85 * cp, shZ = bz + 1.85 * sp
    let up = s.aR, el = -0.12 * (1 - Math.min(1, 1 + s.wrist / 0.3)), vj = s.wrist
    if (k > 0.001) {
      ik(shY, shZ, lerp(0.93, 0.25, s.both), lerp(0.74, 0.7, s.both), UPPER, FORE, -1)
      up = lerpA(up, _ik.a - s.pitch, k); el = lerpA(el, _ik.b - _ik.a, k)
      vj = lerpA(vj, lerp(Math.PI / 2, 0.03, s.both) - _ik.b, k)
    }
    armR.current.rotation.x = up; foreR.current.rotation.x = el; vajra.current.rotation.x = vj
    vajraMesh.current.position.z = -0.45 * k * (1 - s.both)
    up = s.aL; el = -0.12 * (1 - Math.min(1, Math.abs(s.aL) / 0.8))
    if (k > 0.001) {
      ik(shY, shZ, 0.15, lerp(0.62, 0.86, s.both), UPPER, FORE, -1)
      up = lerpA(up, _ik.a - s.pitch, k); el = lerpA(el, _ik.b - _ik.a, k)
    }
    armL.current.rotation.x = up; foreL.current.rotation.x = el

    // 腿：先定脚的落点，再反算膝盖。i=0 右腿（前腿），i=1 左腿
    for (let i = 0; i < 2; i++) {
      const sg = i ? 1 : -1, sw = i ? -w : w, lift = Math.max(0, i ? cw : -cw) * walkAmp
      // 迈步幅度和 v1 的摆腿角一致；身体前倾时脚跟着胯往前挪
      let ay = ANKLE + lift * 0.17, az = hipZ * 0.6 - Math.sin(sw * 0.5 * walkAmp) * 0.9, ar = lift * 0.35
      if (i) az -= Math.abs(s.lunge) * 0.22; else az += s.lunge * 0.28
      ay += s.air * (i ? 0.34 : 0.18); az -= s.air * (i ? 0.25 : 0.02); ar += s.air * (i ? 0.7 : 0.4)
      // 跪地：左膝着地、脚背贴地；右脚踩实。夺元时右腿也跪下
      const kn = i ? k : k * s.both
      const drop = Math.min(L1 - 0.01, hipY - 0.165)
      const ky = ANKLE + 0.03, kz = hipZ + Math.sqrt(Math.max(0, L1 * L1 - drop * drop)) - L2
      if (!i) { ay = lerp(ay, ANKLE, k); az = lerp(az, 0.42, k) }
      ay = lerp(ay, ky, kn); az = lerp(az, kz, kn); ar = lerp(ar, 2.95, kn)
      ik(hipY, hipZ, ay, az, L1, L2, 1)
      const splay = sg * lerp(0.1, 0.22, k), ss = Math.sin(splay), cs = Math.cos(splay), hx = sg * 0.32
      _e.set(_ik.a, splay, 0); _m.compose(_p.set(hx, hipY, hipZ), _q.setFromEuler(_e), _one); thighs.current.setMatrixAt(i, _m)
      let r = _ik.kz - hipZ
      _e.set(_ik.b, splay, 0); _m.compose(_p.set(hx + ss * r, _ik.ky, hipZ + cs * r), _q.setFromEuler(_e), _one); shins.current.setMatrixAt(i, _m)
      // 踝从小腿末端推出来，腿够不到落点时脚也不会脱开
      const fy = _ik.ky - Math.cos(_ik.b) * L2; r += -Math.sin(_ik.b) * L2
      _e.set(ar, splay, 0); _m.compose(_p.set(hx + ss * r, fy, hipZ + cs * r), _q.setFromEuler(_e), _one); feet.current.setMatrixAt(i, _m)
    }
    thighs.current.instanceMatrix.needsUpdate = shins.current.instanceMatrix.needsUpdate = feet.current.instanceMatrix.needsUpdate = true

    // 裙摆跟着胯走，只跟一部分俯仰；跪下时收短
    skirt.current.position.set(0, hipY, hipZ)
    skirt.current.rotation.x = s.pitch * lerp(0.6, 0.35, k)
    skirt.current.scale.y = lerp(1, 0.66 - 0.14 * s.both, k)

    // 背后手臂轻微浮动；背光和法轮自转
    const fl = Math.sin(t * 1.3) * 0.035
    backR.current.rotation.z = -s.spread * 0.6 - fl; backL.current.rotation.z = s.spread * 0.6 + fl
    backR.current.rotation.x = backL.current.rotation.x = Math.sin(t * 0.9) * 0.03
    halo.current.rotation.x = -0.32 - 0.25 * k
    haloSpin.current.rotation.z = -s.spin * 0.35
    wheel.current.rotation.z = -s.spin * 1.6
    // 出光束时法轮从胸口飘出来，正好停在光束起点（身体后仰 0.1 时）
    wheel.current.position.set(0, lerp(1.6, 1.552, s.out), lerp(0.425, 0.558, s.out))
    wheel.current.scale.setScalar(1 + s.out * 0.25 + (b.state === 'beam' ? Math.sin(t * 50) * 0.05 : 0))

    // 颜色：二阶段转赤金，狂暴的 1.6 秒里逐渐过渡
    const red = b.phase === 2 || b.state === 'execute' || devoured
    s.red = b.state === 'rage' ? Math.min(1, s.red + dt / 1.2) : damp(s.red, red ? 1 : 0, 10, dt)
    // 眩晕：发光件一明一暗，和 v1 同样的频率
    const blink = b.state === 'stun' ? 0.25 + 0.75 * (Math.sin(t * 25) > 0 ? 1 : 0) : 1
    // 受击闪白：每次受击只闪一下，连续受击时有间隔，不会一直白着
    s.flCd -= dt; s.fl = Math.max(0, s.fl - dt / 0.12)
    if (b.flash > s.last && b.flash > 0 && s.flCd <= 0) { s.fl = 1; s.flCd = 0.2 }
    s.last = b.flash
    const pulse = 1 + s.red * 0.15 * Math.sin(t * 5), look = LOOKS[world.level].boss // 每关的金身质地不同，发光件不变
    for (const c of mat.all) {
      c.u.tint.value.lerpColors(WHITE, TINT_RED, s.red)
      c.u.body.value.lerpColors(look.body, BODY_RED, s.red)
      c.u.flash.value = s.fl * 0.32
    }
    mat.body.u.glow.value = s.glow * blink * pulse
    mat.cloth.u.glow.value = blink
    mat.halo.u.glow.value = s.glow * pulse * (k > 0.5 ? 0.35 + 0.3 * blink : 1)
    mat.wheel.u.glow.value = s.glow * blink * (1 + s.out * 0.5) * (down ? 0.35 + 0.15 * Math.sin(t * 9) : 1)
    mat.crack.value = Math.max(look.crack, s.red * (down ? 0.75 : 1) * pulse)
    mat.uLag.value = s.lag; mat.uKneel.value = k; mat.uAir.value = s.air

    // 光束：显隐和闪动频率同 v1；外层改成普通混合，亮度略低
    const beamOn = b.state === 'beam'
    beam.current.visible = beamOn
    if (beamOn) {
      mat.beam.opacity = 0.76 + Math.sin(t * 60) * 0.12
      mat.beam.color.copy(b.phase === 2 ? RED_GOLD : GOLD).multiplyScalar(b.phase === 2 ? 1.4 : 1.9)
    }
  }, -1)

  return (
    <group ref={root} visible={false}>
      <group ref={body}>
        <mesh geometry={geo.torso} material={mat.body.m} />
        <mesh geometry={geo.sash} material={mat.cloth.m} />
        <group ref={head} position={[0, 2.02, 0]} scale={1.12}><mesh geometry={geo.head} material={mat.body.m} /></group>
        <group ref={halo} position={[0, 2.38, -0.42]}><mesh ref={haloSpin} geometry={geo.halo} material={mat.halo.m} /></group>
        <mesh ref={wheel} geometry={geo.wheel} material={mat.wheel.m} />
        <group ref={backR} position={[-BACK[0], BACK[1], BACK[2]]}><mesh geometry={geo.backR} material={mat.body.m} /></group>
        <group ref={backL} position={BACK}><mesh geometry={geo.backL} material={mat.body.m} /></group>
        {/* 右臂：金刚杵 */}
        <group ref={armR} position={[-0.75, 1.85, 0]}>
          <mesh geometry={geo.upR} material={mat.body.m} />
          <group ref={foreR} position={[0, -UPPER, 0]}>
            <mesh geometry={geo.foR} material={mat.body.m} />
            <group ref={vajra} position={[0, -FORE, 0]}><mesh ref={vajraMesh} geometry={geo.vajra} material={mat.body.m} /></group>
          </group>
        </group>
        <group ref={armL} position={[0.75, 1.85, 0]}>
          <mesh geometry={geo.upL} material={mat.body.m} />
          <group ref={foreL} position={[0, -UPPER, 0]}><mesh geometry={geo.foL} material={mat.body.m} /></group>
        </group>
      </group>
      <group ref={skirt} position={[0, 0.95, 0]}><mesh geometry={geo.skirt} material={mat.cloth.m} /></group>
      <instancedMesh ref={thighs} args={[geo.thigh, mat.body.m, 2]} frustumCulled={false} />
      <instancedMesh ref={shins} args={[geo.shin, mat.body.m, 2]} frustumCulled={false} />
      <instancedMesh ref={feet} args={[geo.foot, mat.body.m, 2]} frustumCulled={false} />
      {/* 光束挂在 root 下，不随身体俯仰 */}
      <group ref={beam} visible={false}>
        <mesh geometry={geo.beam} material={mat.beam} />
        <mesh geometry={geo.core} material={mat.core} />
      </group>
    </group>
  )
}
