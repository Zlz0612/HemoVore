// 修仙版敌人：每个身体部位一个 InstancedMesh。支点和判定时机同 v1/Enemies；姿态以 v1 为底，待机、收招、扑击、
// 冲锋蓄力、自爆、眩晕、下落有改动，只影响画面。
// 腿、袍摆、头是几种敌人共用的几何体，靠实例染色区分；其余部位每种敌人各一份。全部部位最多 22 次绘制。
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ENEMIES, type EnemyType } from '../../game/config'
import { world, type Corpse, type Enemy } from '../../game/world'
import { INK, ball, box, build, cone, makeCloth, panel, plate, ring, send, sendAttr, swordParts, tube, type Part, type V3 } from './kit'

const CAP = 64 + 48

// ───────── 配色 ─────────
const lin = (c: V3) => new THREE.Color(c[0], c[1], c[2])
const B = {
  thug: lin(ENEMIES.thug.body), gunner: lin(ENEMIES.gunner.body), brute: lin(ENEMIES.brute.body),
  hunter: lin(ENEMIES.hunter.body), bomber: lin(ENEMIES.bomber.body),
}
/** 发光件的颜色取自主题的 enemyAccent：拆成 0~1 的本色和倍率 */
const accent = (t: EnemyType, k = 1) => {
  const a = ENEMIES[t].accent, m = Math.max(a[0], a[1], a[2])
  return { color: new THREE.Color(a[0] / m, a[1] / m, a[2] / m), glow: m * k }
}
const C = {
  indigo: '#142f5c', indigoDark: '#0f1c33', cinnabar: '#74180c', straw: '#8a5a1c', strawDark: '#4e2f0e',
  skin: '#8d6445', hair: '#08090d', silver: '#566270', gold: '#7d5212', paper: '#f59a1c', ink: '#7a0a04',
  stoneDark: '#2a2f32', woodDark: '#1e0f06', night: '#10163a', crimson: '#5a0c12',
} as const
/** 实例染色的占位色：纯红 = 主色，纯绿 = 镶边色 */
const MAIN = '#ff0000', TRIM = '#00ff00'

// ───────── 形状 ─────────
type Sec = [y: number, rx: number, rz: number, cz?: number, cx?: number]
/** 椭圆截面放样，截面从上到下排。caps 指定哪头封口（t 上 b 下），藏在别的零件里的那头不封，省三角形 */
function loft(secs: Sec[], seg = 10, caps: '' | 't' | 'b' | 'tb' = 'tb') {
  const pos: number[] = [], idx: number[] = []
  const put = (s: Sec, i: number) => {
    const a = (i / seg) * Math.PI * 2
    pos.push(Math.sin(a) * s[1] + (s[4] ?? 0), s[0], Math.cos(a) * s[2] + (s[3] ?? 0))
  }
  for (const s of secs) for (let i = 0; i < seg; i++) put(s, i)
  for (let j = 0; j < secs.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + ((i + 1) % seg), c = a + seg, d = b + seg
    idx.push(a, c, b, b, c, d)
  }
  for (const top of [true, false]) {
    if (!caps.includes(top ? 't' : 'b')) continue
    const s = top ? secs[0] : secs[secs.length - 1], o = pos.length / 3
    for (let i = 0; i < seg; i++) put(s, i)
    for (let i = 1; i < seg - 1; i++) top ? idx.push(o, o + i, o + i + 1) : idx.push(o, o + i + 1, o + i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
/** 去掉平滑，露出棱面：石头和木头用 */
function facet(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g
  if (n !== g) g.dispose()
  n.computeVertexNormals()
  return n
}
/** 石块：上下收分不同的盒子，八个角按种子错开一点 */
function rock(w: number, h: number, d: number, top = 0.8, seed = 1) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = Math.sign(p.getX(i)), y = Math.sign(p.getY(i)), z = Math.sign(p.getZ(i))
    const r = Math.sin((x * 3 + y * 5 + z * 7 + seed * 11) * 12.9) * 0.1
    const k = (y > 0 ? top : 1) * (1 + r)
    p.setXYZ(i, (x * w * k) / 2, (y * h * (1 + r * 0.6)) / 2, (z * d * k) / 2)
  }
  return facet(g)
}
/** 石甲片：按轮廓切的厚石片，沿身体弯过去。片与片之间留缝，露出里面发光的芯 */
function slab(pts: [number, number][], z: number, back = false) {
  const g = facet(plate((s) => { s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]); s.closePath() }, 0.09, 0.022, 1))
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i)
    p.setZ(i, p.getZ(i) + z - 0.62 * x * x - 0.5 * (y - 0.16) * (y - 0.16))
  }
  if (back) g.rotateY(Math.PI)
  return facet(g)
}
/** 正反两面的薄片，只要 4 个三角形 */
function sheet2(w: number, h: number, t: number) {
  const p = new Float32Array(36), x = w / 2, y = h / 2
  p.set([-x, -y, t, x, -y, t, x, y, t, -x, -y, t, x, y, t, -x, y, t, x, -y, -t, -x, -y, -t, -x, y, -t, x, -y, -t, -x, y, -t, x, y, -t])
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  g.computeVertexNormals()
  return g
}
/** 符纸：一张发亮的黄纸，两面都有朱砂符文。原点在纸的上沿中点，朝 +Z */
function paper(w: number, h: number, glow: number, m: (g: THREE.BufferGeometry) => THREE.BufferGeometry, detail = true): Part[] {
  const out: Part[] = [{ g: m(sheet2(w, h, 0.007).translate(0, -h / 2, 0)), color: C.paper, glow }]
  if (detail) {
    out.push({ g: m(sheet2(w * 0.14, h * 0.62, 0.013).translate(0, -h * 0.52, 0)), color: C.ink, glow: 0.4 })
    out.push({ g: m(sheet2(w * 0.62, h * 0.07, 0.013).translate(0, -h * 0.26, 0)), color: C.ink, glow: 0.4 })
    out.push({ g: m(sheet2(w * 0.5, h * 0.07, 0.013).translate(0, -h * 0.52, 0)), color: C.ink, glow: 0.4 })
  }
  return out
}
/** 交领：两条斜襟压在胸口 */
const collar = (color: string, z: number, w = 0.055, h = 0.36): Part[] => [
  { g: box(w, h, 0.03).rotateZ(-0.42).rotateX(-0.12).translate(0.075, 0.17, z), color },
  { g: box(w, h * 1.12, 0.03).rotateZ(0.42).rotateX(-0.12).translate(-0.06, 0.155, z + 0.012), color },
]

// ───────── 部位几何体 ─────────
// 躯干以 y=1.15 为原点，头以头心为原点，手脚以肩、胯为原点向下长，支点同 v1，只有两腿间距略窄（0.13 对 0.15）。

const legGeo = () => build([
  { g: loft([[0.04, 0.078, 0.08], [-0.3, 0.085, 0.09], [-0.52, 0.075, 0.08]], 6, ''), color: MAIN },
  { g: loft([[-0.46, 0.088, 0.094], [-0.74, 0.064, 0.074]], 6, 't'), color: TRIM },
  { g: loft([[-0.7, 0.062, 0.1, 0.03], [-0.82, 0.07, 0.145, 0.05]], 6), color: TRIM },
])

/** 袍摆：腰在 y=0，下沿在 y=-1（长度和胖瘦由实例缩放决定）。四片开衩，前面压一条蔽膝。
 *  各片的行高必须一致，不然摆动时折线对不上，里层会顶穿外层 */
const skirtGeo = () => {
  const parts: Part[] = []
  const R = (v: number) => 0.2 + 0.19 * v
  // 相邻两片一里一外互相压住：看得出开衩，又不会透出后面的地面
  for (const [a0, a1, d] of [[0.1, 1.56, 0], [1.4, 3.3, -0.022], [2.98, 4.88, 0], [4.72, 6.2, -0.022]]) {
    parts.push({ g: panel({ y0: 0.05, y1: -0.86, r0: R(0) - 0.008 + d * 0.7, r1: R(0.86) + d, a0, a1, seg: 3, rows: 2, flat: 0.86, thick: 0.02 }), color: MAIN })
    parts.push({ g: panel({ y0: -0.86, y1: -1, r0: R(0.86) + 0.003 + d, r1: R(1) + 0.006 + d, a0, a1, seg: 3, rows: 1, flat: 0.86, thick: 0.026 }), color: TRIM })
  }
  parts.push({ g: panel({ y0: 0.05, y1: -0.86, r0: R(0) + 0.014, r1: R(0.86) + 0.032, a0: -0.3, a1: 0.3, seg: 2, rows: 2, flat: 0.86, thick: 0.03 }), color: TRIM })
  return build(parts)
}

/** 头：脸、后梳的头发、发髻、束带。外门弟子和符修共用（符修的发髻藏在斗笠里） */
const headGeo = () => build([
  { g: tube(0.065, 0.08, 0.16, 6, true).translate(0, -0.18, -0.01), color: C.skin },
  { g: ball(0.155, 8, 6).scale(0.92, 1.08, 0.95).translate(0, -0.005, 0.02), color: C.skin },
  { g: ball(0.172, 8, 6).scale(0.98, 1.0, 1).rotateX(-0.5).translate(0, 0.05, -0.05), color: C.hair },
  { g: box(0.036, 0.13, 0.06).rotateZ(0.08).translate(0.142, -0.02, 0.05), color: C.hair },
  { g: box(0.036, 0.13, 0.06).rotateZ(-0.08).translate(-0.142, -0.02, 0.05), color: C.hair },
  { g: tube(0.05, 0.06, 0.07, 7, true).translate(0, 0.225, -0.04), color: TRIM },
  { g: ball(0.088, 6, 5).scale(1, 0.95, 1).translate(0, 0.305, -0.04), color: C.hair },
  { g: box(0.3, 0.022, 0.022).rotateY(0.25).translate(0, 0.295, -0.04), color: C.gold },
  { g: sheet2(0.045, 0.3, 0.007).rotateX(0.35).rotateZ(0.16).translate(0.05, 0.08, -0.215), color: TRIM },
  { g: sheet2(0.045, 0.24, 0.007).rotateX(0.35).rotateZ(-0.16).translate(-0.05, 0.1, -0.215), color: TRIM },
  { g: sheet2(0.042, 0.016, 0.01).rotateZ(0.12).translate(0.055, 0.005, 0.163), color: '#ff9a3c', glow: 1.3 },
  { g: sheet2(0.042, 0.016, 0.01).rotateZ(-0.12).translate(-0.055, 0.005, 0.163), color: '#ff9a3c', glow: 1.3 },
])

// 外门弟子
const thugTorso = () => build([
  { g: loft([[0.385, 0.075, 0.075], [0.355, 0.24, 0.115], [0.28, 0.335, 0.15], [0.06, 0.275, 0.18], [-0.15, 0.185, 0.15], [-0.26, 0.2, 0.165]], 10, 'b'), color: B.thug },
  { g: loft([[-0.12, 0.206, 0.172], [-0.225, 0.238, 0.205]], 10), color: C.indigo },
  { g: box(0.09, 0.09, 0.03).translate(0, -0.175, 0.197), color: C.gold },
  ...collar(C.indigo, 0.168),
  { g: tube(0.1, 0.1, 0.03, 7).rotateX(Math.PI / 2).translate(0, 0.13, -0.175), color: C.indigo },
])
/** 收口的箭袖：上臂袖子外张，小臂戴护腕，肘部略弯 */
const armGeo = (sleeve: THREE.ColorRepresentation, cuff: string, slim = 1) => () => build([
  { g: loft([[0.11, 0.008, 0.008], [0.075, 0.085 * slim, 0.09 * slim], [0.0, 0.112 * slim, 0.115 * slim], [-0.16, 0.1 * slim, 0.105 * slim], [-0.36, 0.125 * slim, 0.13 * slim, 0.012]], slim < 1 ? 6 : 7, 'b'), color: sleeve },
  { g: loft([[-0.3, 0.075, 0.075, 0.012], [-0.42, 0.07, 0.07, 0.03], [-0.57, 0.052, 0.055, 0.062]], 5, ''), color: cuff },
  { g: ball(0.06, 5, 3).scale(0.85, 1.15, 1).translate(0, -0.615, 0.07), color: C.skin },
])
const thugSword = () => build(swordParts({ len: 1.18, w: 0.062, blade: '#8c9dab', guard: C.gold, grip: INK.darkWood, glow: 0.3, tassel: C.cinnabar }))

// 符修弟子
const gunnerTorso = () => build([
  { g: loft([[0.3, 0.22, 0.14], [0.16, 0.285, 0.185], [-0.14, 0.215, 0.17], [-0.26, 0.21, 0.175]], 9, 'b'), color: B.gunner },
  // 披肩
  { g: loft([[0.38, 0.09, 0.09], [0.3, 0.27, 0.17], [0.17, 0.35, 0.225]], 9, ''), color: C.cinnabar },
  { g: loft([[0.175, 0.352, 0.227], [0.14, 0.36, 0.233]], 9, ''), color: C.gold },
  { g: loft([[-0.12, 0.228, 0.185], [-0.22, 0.262, 0.232]], 9, ''), color: C.cinnabar },
  { g: loft([[0.44, 0.075, 0.075, 0.005], [0.37, 0.1, 0.1, 0.005]], 7, 't'), color: C.gold },
  { g: sheet2(0.06, 0.24, 0.012).rotateX(-0.42).translate(0, 0.25, 0.19), color: C.gold },
  // 腰间挂一叠备用的符
  ...paper(0.1, 0.24, 0.6, (g) => g.rotateX(-0.36).rotateY(0.75).translate(0.2, -0.2, 0.17), false),
  ...paper(0.1, 0.2, 0.6, (g) => g.rotateX(-0.36).rotateY(1.3).translate(0.265, -0.2, 0.06), false),
])
/** 超宽袖：抬手时袖口垂向手臂的 -Z 一侧，也就是朝下 */
const gunnerArm = () => {
  const s: Sec[] = [[0.105, 0.008, 0.008], [0.055, 0.095, 0.1], [-0.16, 0.105, 0.14, -0.02], [-0.36, 0.13, 0.22, -0.1], [-0.52, 0.155, 0.31, -0.2]]
  return build([
    { g: loft(s, 8, ''), color: B.gunner },
    { g: loft([[-0.5, 0.162, 0.318, -0.19], [-0.555, 0.168, 0.335, -0.215]], 8, ''), color: C.cinnabar },
    // 袖口里的暗面
    { g: loft([[-0.55, 0.166, 0.333, -0.214]], 8, 'b'), color: C.woodDark },
    { g: loft([[-0.5, 0.05, 0.05, 0.03], [-0.6, 0.045, 0.045, 0.04]], 5, ''), color: C.skin },
    { g: ball(0.06, 5, 3).scale(0.85, 1.2, 1).translate(0, -0.635, 0.045), color: C.skin },
  ])
}
/** 大斗笠：俯视时的大圆，识别符修全靠它 */
const hatGeo = () => {
  const S = (r: number, y: number): Sec => [y, r, r]
  return build([
    { g: loft([S(0.012, 0.44), S(0.07, 0.4), S(0.24, 0.27)], 12, ''), color: C.straw },
    { g: loft([S(0.24, 0.272), S(0.312, 0.228)], 12, ''), color: C.strawDark },
    { g: loft([S(0.308, 0.229), S(0.565, 0.088)], 12, ''), color: C.straw },
    { g: loft([S(0.56, 0.09), S(0.64, 0.045), S(0.64, 0.02)], 12, ''), color: C.cinnabar },
    // 里衬：反过来的浅锥
    { g: loft([S(0.64, 0.022), S(0.05, 0.27)], 12, ''), color: C.woodDark },
    { g: ball(0.05, 4, 3).translate(0, 0.45, 0), color: C.cinnabar },
  ])
}
/** 手里的符箓：三张扇形排开，下端夹在指间 */
const talismanGeo = () => build([
  ...paper(0.15, 0.38, 1.15, (g) => g.translate(0, 0.38, 0.02)),
  ...paper(0.13, 0.34, 1.0, (g) => g.translate(0, 0.34, 0).rotateZ(0.5).rotateY(0.5), false),
  ...paper(0.13, 0.34, 1.0, (g) => g.translate(0, 0.34, 0).rotateZ(-0.5).rotateY(-0.5), false),
])

// 镇山力士：里面一层发光的芯，外面贴石甲，石缝就是发光裂纹
const bruteTorso = () => {
  const a = accent('brute', 0.62), st = B.brute, dk = C.stoneDark
  const p: Part[] = [
    { g: loft([[0.42, 0.3, 0.2], [0.3, 0.46, 0.29], [0.05, 0.43, 0.3], [-0.12, 0.35, 0.265], [-0.3, 0.27, 0.225]], 8), ...a },
    // 领口压一圈石头，只在边上漏一线光
    { g: rock(0.6, 0.14, 0.38, 0.8, 16).translate(0, 0.42, 0), color: dk },
    // 胸前五片
    { g: slab([[0.02, 0.4], [0.05, 0.2], [0.24, 0.13], [0.47, 0.24], [0.42, 0.42]], 0.29), color: st },
    { g: slab([[-0.03, 0.4], [-0.42, 0.42], [-0.47, 0.17], [-0.2, 0.2], [-0.01, 0.12]], 0.29), color: st },
    { g: slab([[0.02, 0.08], [0.25, 0.08], [0.45, 0.17], [0.38, -0.06], [0.07, -0.08]], 0.285), color: dk },
    { g: slab([[-0.04, 0.09], [-0.2, 0.15], [-0.46, 0.11], [-0.36, -0.08], [0.02, -0.06]], 0.285), color: st },
    { g: slab([[-0.27, -0.12], [0.02, -0.105], [0.27, -0.115], [0.2, -0.27], [-0.2, -0.27]], 0.275), color: st },
    // 背后四片
    { g: slab([[0.03, 0.42], [-0.02, 0.18], [0.2, 0.1], [0.47, 0.2], [0.42, 0.42]], 0.29, true), color: st },
    { g: slab([[-0.02, 0.42], [-0.42, 0.42], [-0.47, 0.13], [-0.24, 0.05], [-0.07, 0.17]], 0.29, true), color: st },
    { g: slab([[-0.04, 0.13], [-0.21, 0.01], [-0.4, 0.06], [-0.3, -0.24], [0.02, -0.25]], 0.285, true), color: dk },
    { g: slab([[0.0, 0.12], [0.2, 0.05], [0.44, 0.14], [0.3, -0.24], [0.06, -0.25]], 0.285, true), color: st },    { g: rock(0.12, 0.34, 0.36, 0.9, 7).rotateZ(-0.35).translate(0.36, -0.03, 0), color: dk },
    { g: rock(0.12, 0.34, 0.36, 0.9, 8).rotateZ(0.35).translate(-0.36, -0.03, 0), color: dk },
    // 肩石
    { g: facet(new THREE.IcosahedronGeometry(0.27, 0)).scale(1.05, 0.86, 1).rotateZ(0.2).translate(0.51, 0.36, 0), color: st },
    { g: facet(new THREE.IcosahedronGeometry(0.27, 0)).scale(1.05, 0.86, 1).rotateZ(-0.2).rotateY(1).translate(-0.51, 0.36, 0), color: st },
    { g: rock(0.2, 0.16, 0.2, 0.4, 9).rotateZ(-0.25).translate(0.55, 0.59, 0), color: dk },
    { g: rock(0.2, 0.16, 0.2, 0.4, 10).rotateZ(0.25).translate(-0.55, 0.59, 0), color: dk },
    // 腰间粗绳和镇石牌
    { g: ring(0.28, 0.05, 12, 5).rotateX(Math.PI / 2).scale(1.05, 1, 0.84).translate(0, -0.24, 0), color: C.gold },
    { g: rock(0.17, 0.13, 0.08, 1.1, 11).rotateX(-0.15).translate(0, -0.255, 0.31), color: dk },
  ]
  return build(p)
}
const bruteHead = () => {
  const a = accent('brute')
  return build([
    { g: rock(0.25, 0.24, 0.25, 0.82, 12).translate(0, -0.02, 0.07), color: B.brute },
    { g: rock(0.29, 0.09, 0.3, 0.85, 13).translate(0, 0.1, 0.06), color: C.stoneDark },
    { g: rock(0.17, 0.12, 0.06, 1.2, 14).translate(0, -0.1, 0.19), color: C.stoneDark },
    { g: rock(0.1, 0.12, 0.1, 0.6, 15).translate(0, 0.18, 0.04), color: C.gold },
    { g: box(0.06, 0.026, 0.02).rotateZ(0.2).translate(0.055, 0.01, 0.2), ...a },
    { g: box(0.06, 0.026, 0.02).rotateZ(-0.2).translate(-0.055, 0.01, 0.2), ...a },
  ])
}
const bruteArm = () => build([
  { g: loft([[0.05, 0.14, 0.14], [-0.3, 0.12, 0.12], [-0.62, 0.1, 0.1, 0.04]], 7), ...accent('brute', 0.62) },
  { g: rock(0.25, 0.27, 0.27, 0.95, 21).translate(0, -0.1, 0), color: B.brute },
  { g: rock(0.32, 0.3, 0.34, 0.8, 22).rotateX(-0.12).translate(0, -0.43, 0.03), color: B.brute },
  { g: rock(0.35, 0.08, 0.37, 1, 23).rotateX(-0.12).translate(0, -0.55, 0.045), color: C.stoneDark },
  { g: rock(0.21, 0.19, 0.23, 1.1, 24).translate(0, -0.7, 0.06), color: C.stoneDark },
])
/** 石锤：握点在原点，锤头朝 -Y，锤面沿 Z */
const hammerGeo = () => {
  const a = accent('brute', 0.75), y = -1.12
  const face = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2).translate(0, y, 0)
  return build([
    { g: tube(0.045, 0.045, 1.5, 6).translate(0, -0.45, 0), color: C.woodDark },
    { g: tube(0.07, 0.05, 0.1, 6).translate(0, 0.32, 0), color: C.gold },
    { g: face(tube(0.24, 0.24, 0.82, 8)), ...a },
    { g: face(facet(tube(0.33, 0.31, 0.3, 8)).translate(0, 0.27, 0)), color: B.brute },
    { g: face(facet(tube(0.31, 0.33, 0.3, 8)).translate(0, -0.27, 0)), color: B.brute },
    { g: face(facet(tube(0.29, 0.29, 0.16, 8))), color: C.stoneDark },
    { g: face(tube(0.345, 0.345, 0.06, 8).translate(0, 0.3, 0)), color: C.gold },
    { g: face(tube(0.345, 0.345, 0.06, 8).translate(0, -0.3, 0)), color: C.gold },
  ])
}

// 执法剑修
const hunterTorso = () => build([
  { g: loft([[0.32, 0.18, 0.12], [0.22, 0.255, 0.155], [0.04, 0.22, 0.16], [-0.16, 0.155, 0.13], [-0.26, 0.18, 0.15]], 9, 'b'), color: B.hunter },
  { g: loft([[-0.12, 0.174, 0.149], [-0.225, 0.215, 0.202]], 9, ''), color: C.silver },
  ...collar(C.silver, 0.152, 0.04, 0.26).map((p) => ({ ...p, g: p.g.translate(0, 0.045, -0.005) })),
  // 尖角云肩
  { g: loft([[0.36, 0.09, 0.09], [0.31, 0.2, 0.135], [0.24, 0.27, 0.175]], 9, 't'), color: C.crimson },
  ...[1, -1].flatMap((k): Part[] => [
    { g: loft([[0.13, 0.05, 0.06], [0.08, 0.12, 0.125], [-0.03, 0.15, 0.155]], 6, 't').rotateZ(-0.35 * k).translate(0.33 * k, 0.33, 0), color: C.silver },
    { g: loft([[-0.02, 0.155, 0.16], [-0.055, 0.17, 0.175]], 6, '').rotateZ(-0.35 * k).translate(0.33 * k, 0.33, 0), color: C.gold },
  ]),
  // 背剑匣的斜带
  { g: sheet2(0.05, 0.56, 0.01).rotateZ(-0.7).translate(0, 0.06, 0.172), color: C.gold },
])
const hunterHead = () => build([
  { g: tube(0.06, 0.075, 0.16, 6, true).translate(0, -0.18, -0.01), color: C.skin },
  { g: ball(0.148, 8, 6).scale(0.88, 1.12, 0.95).translate(0, -0.005, 0.02), color: C.skin },
  { g: ball(0.165, 8, 6).scale(0.95, 1.02, 1).rotateX(-0.5).translate(0, 0.045, -0.05), color: C.hair },
  // 高冠：上宽下窄，前面一条银脊
  { g: loft([[0.52, 0.115, 0.07, -0.07], [0.33, 0.085, 0.075, -0.03], [0.17, 0.115, 0.12, -0.015]], 6, 't'), color: C.night },
  { g: loft([[0.21, 0.122, 0.126, -0.015], [0.165, 0.128, 0.135, -0.015]], 6, 't'), color: C.gold },
  { g: sheet2(0.03, 0.34, 0.01).rotateX(-0.2).translate(0, 0.36, 0.055), color: C.silver },
  { g: box(0.34, 0.024, 0.024).translate(0, 0.27, -0.03), color: C.gold },
  { g: sheet2(0.045, 0.016, 0.01).rotateZ(0.2).translate(0.052, 0.005, 0.157), ...accent('hunter', 0.7) },
  { g: sheet2(0.045, 0.016, 0.01).rotateZ(-0.2).translate(-0.052, 0.005, 0.157), ...accent('hunter', 0.7) },
])
/** 剑匣：以匣身中点为原点，剑柄从上端露出来 */
const boxGeo = () => {
  const a = accent('hunter', 0.75)
  const p: Part[] = [
    { g: box(0.31, 1.12, 0.17), color: C.woodDark },
  ]
  for (const y of [0.5, 0.02, -0.52]) p.push({ g: box(0.335, 0.075, 0.195).translate(0, y, 0), color: C.gold })
  p.push({ g: new THREE.PlaneGeometry(0.05, 0.36).rotateY(Math.PI).translate(0, 0.26, -0.092), ...a })
  p.push({ g: new THREE.PlaneGeometry(0.05, 0.36).rotateY(Math.PI).translate(0, -0.23, -0.092), ...a })
  p.push({ g: box(0.29, 0.05, 0.11).translate(0, 0.575, 0), color: C.silver })
  for (const [x, h, r] of [[-0.1, 0.24, 0.12], [0, 0.32, 0], [0.1, 0.24, -0.12]]) {
    const m = (g: THREE.BufferGeometry) => g.rotateZ(r).translate(x, 0.56, 0)
    p.push({ g: m(tube(0.022, 0.022, h, 4, true).translate(0, 0.05 + h / 2, 0)), color: C.crimson })
    p.push({ g: m(ball(0.038, 4, 3).translate(0, 0.07 + h, 0)), ...a })
  }
  return build(p)
}
/** 披风：y=0 是肩，向下 1.18。外面夜蓝，里子朱红，下摆分两尾 */
const capeGeo = () => {
  const seg = 6, L = 1.18
  // 上半截不弯，行数都留给会扬起的下半截
  const sheet = (side: number, vs: number[]) => {
    const pos: number[] = [], idx: number[] = [], rr = vs.length - 1
    for (let j = 0; j <= rr; j++) for (let i = 0; i <= seg; i++) {
      const v = vs[j], u = (i / seg) * 2 - 1
      const w = 0.27 + 0.27 * v
      // 下沿正中往上收，分成两尾
      const len = L * (i === seg / 2 ? 0.8 : 1)
      pos.push(u * w, -v * len, (1 - u * u) * -0.07 - 0.27 * v * v + (side ? 0.02 : 0))
    }
    for (let j = 0; j < rr; j++) for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1
      side ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    return g
  }
  return build([
    { g: sheet(0, [0, 0.4, 0.62, 0.82, 0.91]), color: '#0b1030' },
    { g: sheet(0, [0.91, 1]), color: C.gold },
    { g: sheet(1, [0, 0.4, 0.62, 0.82, 1]), color: C.crimson },
  ])
}

// 爆符傀儡
const bomberTorso = () => {
  const w = B.bomber
  return build([
    { g: facet(loft([[0.42, 0.1, 0.09], [0.34, 0.24, 0.16], [0.08, 0.255, 0.185], [-0.05, 0.16, 0.13]], 8)), color: w },
    { g: tube(0.05, 0.05, 0.78, 6).rotateZ(Math.PI / 2).translate(0, 0.31, 0), color: C.woodDark },
    { g: ball(0.1, 7, 4).translate(0, -0.11, 0), color: C.woodDark },
    { g: facet(loft([[-0.17, 0.14, 0.12], [-0.27, 0.2, 0.15], [-0.4, 0.13, 0.11]], 8)), color: w },
    // 胸口的引信大符，下端已经在烧
    ...paper(0.22, 0.5, 1.2, (g) => g.rotateX(-0.16).translate(0, 0.36, 0.17)),
    { g: box(0.225, 0.05, 0.03).rotateX(-0.16).translate(0, -0.14, 0.262), color: '#ff4a12', glow: 3 },
    ...paper(0.17, 0.4, 1.0, (g) => g.rotateX(0.1).translate(0.09, 0.34, -0.185)),
    ...paper(0.15, 0.34, 1.0, (g) => g.rotateX(0.1).rotateZ(-0.2).translate(-0.11, 0.3, -0.195), false),
    ...paper(0.13, 0.3, 1.0, (g) => g.rotateX(-0.1).rotateY(1.45).translate(0.25, 0.24, 0), false),
    ...paper(0.13, 0.3, 1.0, (g) => g.rotateX(-0.1).rotateY(-1.45).translate(-0.25, 0.24, 0), false),
    ...paper(0.12, 0.24, 1.0, (g) => g.rotateX(-0.1).rotateY(0.6).translate(0.12, -0.24, 0.14), false),
    ...paper(0.12, 0.24, 1.0, (g) => g.rotateX(-0.1).rotateY(-2.4).translate(-0.12, -0.24, -0.12), false),
  ])
}
const bomberHead = () => build([
  { g: tube(0.04, 0.05, 0.14, 6).translate(0, -0.2, -0.01), color: C.woodDark },
  { g: facet(ball(0.185, 8, 6)).scale(0.95, 1, 0.95), color: B.bomber },
  { g: tube(0.18, 0.18, 0.018, 8).translate(0, -0.055, 0.004), color: C.woodDark },
  { g: tube(0.05, 0.065, 0.1, 6).translate(0, 0.2, 0), color: C.woodDark },
  { g: ball(0.036, 6, 5).translate(-0.075, 0.02, 0.15), color: '#ff5a14', glow: 2.2 },
  { g: ball(0.036, 6, 5).translate(0.075, 0.02, 0.15), color: C.woodDark },
  ...paper(0.12, 0.26, 1.15, (g) => g.rotateX(-0.12).translate(0.045, 0.15, 0.165)),
])
/** 木偶的手和腿是同一根：两节木杆、三个关节球、末端一块木头 */
const limbGeo = () => build([
  { g: ball(0.08, 6, 4), color: C.woodDark },
  { g: facet(tube(0.055, 0.068, 0.24, 6)).translate(0, -0.18, 0), color: B.bomber },
  { g: ball(0.066, 6, 4).translate(0, -0.32, 0), color: C.woodDark },
  { g: facet(tube(0.075, 0.05, 0.24, 6)).translate(0, -0.45, 0), color: B.bomber },
  { g: rock(0.12, 0.1, 0.19, 0.85, 31).translate(0, -0.61, 0.03), color: C.woodDark },
  ...paper(0.12, 0.27, 1.0, (g) => g.rotateX(-0.1).translate(0, -0.34, 0.085), false),
  ...paper(0.1, 0.22, 1.0, (g) => g.rotateX(0.12).translate(0, -0.13, -0.08), false),
])

// ───────── 部位表 ─────────
type Key = 'leg' | 'skirt' | 'head' | 'tTorso' | 'tArm' | 'tSword' | 'gTorso' | 'gArm' | 'gHat' | 'gPaper'
  | 'bTorso' | 'bHead' | 'bArm' | 'bHammer' | 'hTorso' | 'hHead' | 'hArm' | 'hCape' | 'hBox' | 'pTorso' | 'pHead' | 'pLimb'
type Mat = 'plain' | 'dye' | 'skirt' | 'cape'
/** 几何体、材质、每个敌人用几个实例 */
const DEFS: Record<Key, [geo: () => THREE.BufferGeometry, mat: Mat, per: number]> = {
  leg: [legGeo, 'dye', 2], skirt: [skirtGeo, 'skirt', 1], head: [headGeo, 'dye', 1],
  tTorso: [thugTorso, 'plain', 1], tArm: [armGeo(B.thug, C.indigo), 'plain', 2], tSword: [thugSword, 'plain', 1],
  gTorso: [gunnerTorso, 'plain', 1], gArm: [gunnerArm, 'plain', 2], gHat: [hatGeo, 'plain', 1], gPaper: [talismanGeo, 'plain', 2],
  bTorso: [bruteTorso, 'plain', 1], bHead: [bruteHead, 'plain', 1], bArm: [bruteArm, 'plain', 2], bHammer: [hammerGeo, 'plain', 1],
  hTorso: [hunterTorso, 'plain', 1], hHead: [hunterHead, 'plain', 1], hArm: [armGeo(B.hunter, C.silver, 0.88), 'plain', 2],
  hCape: [capeGeo, 'cape', 1], hBox: [boxGeo, 'plain', 1],
  pTorso: [bomberTorso, 'plain', 1], pHead: [bomberHead, 'plain', 1], pLimb: [limbGeo, 'plain', 4],
}
const KEYS = Object.keys(DEFS) as Key[]

interface Slot {
  key: Key; geo: THREE.BufferGeometry; mat: THREE.Material; cap: number; mesh: THREE.InstancedMesh | null; n: number; last: number
  /** 闪白、变暗、发光倍率。各部位实例数不同，所以各有一份 */
  state: THREE.InstancedBufferAttribute
  main: THREE.InstancedBufferAttribute | null; trim: THREE.InstancedBufferAttribute | null
  /** 布料：相位、飘起程度、两腿前后差 */
  sway: THREE.InstancedBufferAttribute | null
}
const inst = (g: THREE.BufferGeometry, name: string, cap: number) => {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3)
  a.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute(name, a)
  return a
}

// 发光件死后只留下很暗的底色：符纸本身是亮黄的，光靠去掉自发光还是太白
const CHAR = `
  vColor.rgb *= 1.0 - 0.82 * aState.y * min(1.0, aGlow);`
// 占位色换成实例的门派色。color_vertex 在 begin_vertex 之前，这里改 vColor 是有效的
const DYE_DECL = 'attribute vec3 aMain; attribute vec3 aTrim;'
const DYE = `
  if (color.r > 0.99 && color.g < 0.01) vColor.rgb = aMain;
  else if (color.g > 0.99 && color.r < 0.01) vColor.rgb = aTrim;` + CHAR
// 袍摆：左右两半跟着各自那条腿前后走，跑起来整体往后拖，再加一点抖动
const SKIRT = `
  float sk = clamp(-position.y, 0.0, 1.0);
  // 胯比腰低一截，胯以上不跟腿走，否则大腿根会从袍子里顶出来
  transformed.z += max(0.0, sk - 0.24) / 0.76 * aSway.z * clamp(position.x / 0.2, -1.0, 1.0);
  transformed.z -= sk * sk * aSway.y * 0.16;
  transformed.xz += normalize(position.xz) * sk * sin(uTime * 8.0 + aSway.x + position.x * 9.0 + position.z * 5.0) * (0.008 + 0.022 * aSway.y);`
// 披风：上半截贴着背（剑匣压在外面），过腰以后才按速度向后扬起
const CAPE = `
  float cs = max(0.0, -position.y - 0.42);
  float ca = aSway.y * 1.05 * smoothstep(0.0, 0.55, cs) + 0.1 * sin(uTime * 5.0 + aSway.x - cs * 5.0 + position.x * 3.0) * smoothstep(0.0, 0.5, cs) * (0.35 + aSway.y);
  transformed.z -= cs * sin(ca);
  transformed.y += cs * (1.0 - cos(ca));
  transformed.x *= 1.0 + 0.12 * cs * aSway.y;`

function makeSlots(): Record<Key, Slot> {
  const rim: V3 = [0.12, 0.15, 0.19]
  const mats: Record<Mat, THREE.Material> = {
    plain: makeCloth({ state: true, rim, vertex: CHAR }).m,
    dye: makeCloth({ state: true, rim, extraDecl: DYE_DECL, vertex: DYE }).m,
    skirt: makeCloth({ state: true, rim, extraDecl: DYE_DECL + ' attribute vec3 aSway;', vertex: DYE + SKIRT }).m,
    cape: makeCloth({ state: true, rim, extraDecl: 'attribute vec3 aSway;', vertex: CAPE }).m,
  }
  return Object.fromEntries(KEYS.map((key) => {
    const [make, mat, per] = DEFS[key]
    const geo = make(), cap = CAP * per, dyed = mat === 'dye' || mat === 'skirt'
    const slot: Slot = {
      key, geo, mat: mats[mat], cap, mesh: null, n: 0, last: -1, state: inst(geo, 'aState', cap),
      main: dyed ? inst(geo, 'aMain', cap) : null, trim: dyed ? inst(geo, 'aTrim', cap) : null,
      sway: mat === 'skirt' || mat === 'cape' ? inst(geo, 'aSway', cap) : null,
    }
    return [key, slot]
  })) as Record<Key, Slot>
}

// ───────── 姿态 ─────────
interface Pose {
  torsoPitch: number; headPitch: number; headRoll: number
  /** 手臂外张：两边都是正数向外（v1 的左右符号会让手臂穿进身体，宽袖子藏不住） */
  armL: number; armR: number; armLz: number; armRz: number; legL: number; legR: number
  /** 武器在身体坐标里的角度：0 朝下，-90° 朝前，-180° 朝上。wepZ 是向外撇 */
  wep: number; wepZ: number
  /** 发光倍率、披风和袍摆扬起程度 */
  glow: number; fly: number
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k

function poseFor(e: Enemy, t: number, out: Pose) {
  const type = e.type, an = e.attackAnim
  const walkAmp = Math.min(1, e.moveSpd / 3.5)
  const w = Math.sin(e.walk * 2.2)
  out.torsoPitch = 0.08 * walkAmp; out.headPitch = 0; out.headRoll = 0; out.armLz = 0.1; out.armRz = 0.1
  out.legL = w * 0.75 * walkAmp; out.legR = -w * 0.75 * walkAmp
  out.armL = -w * 0.6 * walkAmp; out.armR = w * 0.6 * walkAmp
  out.wep = -1.8; out.wepZ = 0; out.glow = 1; out.fly = Math.min(1, e.moveSpd / 6.5)
  const ranged = type === 'gunner' || type === 'hunter'
  if (ranged) { out.armR = -1.45; out.armL = -1.25; out.armLz = 0.4; out.wep = 0 }
  if (type === 'thug') { out.armR = -0.35 + w * 0.25 * walkAmp; out.armRz = 0.25; out.wep = -1.85 + w * 0.08 * walkAmp; out.wepZ = 0.45 }
  // 力士平时把锤扛在肩上
  if (type === 'brute') { out.armR = -1.05 + w * 0.06 * walkAmp; out.armRz = 0.16; out.wep = -3.95 + w * 0.04 * walkAmp; out.armL -= 0.1; out.armLz = 0.3; out.wepZ = 0.1 }
  // 剑修左手背在身后，只用右手剑指；投雷符时右手高举
  if (type === 'hunter') { out.armL = 0.55; out.armLz = -0.1; out.armR = -1.45 - 1.3 * an; out.glow = 1 + an }
  // 傀儡佝偻、歪头、两臂张开，走路一颠一颠
  if (type === 'bomber') {
    out.torsoPitch += 0.32; out.headPitch = -0.12; out.headRoll = 0.32 + Math.sin(t * 5 + e.id) * 0.08
    out.armL = -0.45 - w * 0.5 * walkAmp; out.armR = -0.45 + w * 0.5 * walkAmp; out.armLz = out.armRz = 1.0
    out.glow = 0.9 + 0.2 * Math.sin(t * 4 + e.id * 1.7)
  }
  switch (e.state) {
    case 'windup':
      // v1 的 2.6 和 2.9 减去一整圈：终点一样，举起的过程走身前，不从背后翻上去
      if (type === 'thug') { out.armR = mix(out.armR, 2.6 - Math.PI * 2, an); out.wep = mix(out.wep, -4.05, an); out.wepZ = mix(0.45, 0.1, an); out.torsoPitch = -0.15 * an; out.armL = mix(out.armL, -0.7, an) }
      if (type === 'brute') { out.armR = mix(out.armR, 2.9 - Math.PI * 2, an); out.armL = mix(out.armL, 2.9 - Math.PI * 2, an); out.armRz = mix(0.16, -0.32, an); out.armLz = mix(0.3, -0.5, an); out.wep = -4.05; out.wepZ = 0; out.torsoPitch = -0.25 * an; out.glow = 1 + 1.4 * an }
      if (ranged) { out.armR = -1.57; out.glow = 1 + 1.6 * an }
      if (type === 'gunner') out.armL = -1.4
      break
    case 'recover':
      // 劈下后停住的时间和 v1 一样（0.25 / 0.4 秒前），之后不再跳回待机，而是收势过去
      if (type === 'thug') { const k = Math.min(1, e.t / 0.25); out.armR = mix(out.armR, -1.3, k); out.wep = mix(out.wep, -1.15, k); out.wepZ = mix(out.wepZ, -0.25, k); out.torsoPitch = mix(out.torsoPitch, 0.22, k) }
      if (type === 'brute') {
        const k = Math.min(1, e.t / 0.4)
        out.armR = mix(out.armR, -1.0, k); out.armL = mix(out.armL, -1.0, k); out.armRz = mix(out.armRz, -0.3, k); out.armLz = mix(out.armLz, -0.45, k)
        out.wep = mix(out.wep, -0.85, k); out.wepZ = mix(out.wepZ, -0.15, k); out.torsoPitch = mix(out.torsoPitch, 0.45, k); out.glow = 1 + 0.8 * k
      }
      break
    // 冲锋和扑击的蓄力里 attackAnim 停在 0 附近（world 里一加一减正好抵消），进度要用剩余时间算
    case 'chargeWind': {
      const k = Math.min(1, Math.max(0, 1 - e.t / 0.9)), q = Math.min(1, k * 4)
      out.torsoPitch = 0.5 * k; out.armL = mix(out.armL, 0.6, q); out.armR = mix(out.armR, 0.6, q)
      out.wep = mix(out.wep, 1.32 - Math.PI * 2, q); out.wepZ = mix(out.wepZ, 0.25, q)
      out.glow = 1 + 1.2 * k; out.legL = 0.5 * k; out.legR = -0.45 * k
      break
    }
    case 'charge': out.torsoPitch = 0.6; out.armL = out.armR = 0.9; out.legL = w * 1.2; out.legR = -w * 1.2; out.wep = 1.45; out.wepZ = 0.25; out.glow = 2.2; out.fly = 1; break
    // 扑击：先压低身子把剑收到腰后，再整个人递出去
    case 'lungeWind': {
      const k = Math.min(1, Math.max(0, 1 - e.t / 0.45) * 1.6)
      out.torsoPitch = 0.45 * k; out.armR = mix(out.armR, 0.95, k); out.armL = mix(out.armL, -1.2, k)
      out.wep = mix(out.wep, -1.57, k); out.wepZ = mix(out.wepZ, 0.05, k); out.legL = -0.55 * k; out.legR = 0.55 * k
      break
    }
    case 'lunge': out.torsoPitch = 0.62; out.armR = -1.6; out.armRz = 0; out.wep = -1.57; out.wepZ = 0.05; out.armL = 1.0; out.armLz = 0.5; out.legL = -0.75; out.legR = 0.9; out.fly = 1; break
    // 自爆：身子后仰、手臂往上举，符越烧越亮
    case 'fuse': {
      const k = 1 - Math.max(0, Math.min(1, e.t / 0.8)), j = Math.sin(t * 46 + e.id)
      out.torsoPitch = mix(0.32, -0.12, k); out.headPitch = -0.3 * k; out.headRoll = 0.3 + j * 0.12
      out.armL = -0.5 + j * 0.12; out.armR = -0.5 - j * 0.12; out.armLz = out.armRz = 1.0 + 0.9 * k
      out.legL = 0.12; out.legR = -0.12; out.glow = 1.4 + 1.6 * k + (Math.sin(e.t * 40) > 0 ? 1.4 : 0)
      break
    }
    case 'stagger': out.torsoPitch = -0.35; out.headPitch = -0.4; out.armL = 0.6; out.armR = 0.5; out.armLz = 0.6; out.armRz = 0.6; out.wep = -0.9; out.wepZ = 0.8; break
    case 'stun': out.torsoPitch = 0.4 + Math.sin(t * 6) * 0.1; out.headPitch = 0.5; out.headRoll = Math.sin(t * 6 + 1) * 0.25; out.armL = out.armR = 0.2; out.armLz = 0.2; out.armRz = 0.35; out.wep = type === 'brute' ? 1.32 : -0.75; out.wepZ = 0.5; out.glow = 0.5; break
    case 'grabbed': {
      const f = Math.sin(t * 34 + e.id)
      out.armL = -2 + f * 0.8; out.armR = -2 - f * 0.8; out.legL = f * 0.9; out.legR = -f * 0.9; out.armLz = 0.5; out.armRz = 0.5; out.headPitch = -0.6; out.torsoPitch = -0.3
      out.wep = out.armR - 0.9; out.wepZ = 0.5; out.fly = 0.5
      break
    }
    case 'drop': out.armL = out.armR = -2.5; out.armLz = 0.8; out.armRz = 0.8; out.legL = 0.5; out.legR = -0.3; out.wep = -3.6; out.wepZ = 0.2; out.fly = 1.9; out.glow = 1.6; break
    case 'dodge': out.torsoPitch = -0.3; out.fly = 1; out.legL = -0.6; out.legR = 0.5; break
  }
  // 长袍里迈不开大步，腿摆幅收一些，免得膝盖顶穿袍子
  if (ranged) { out.legL *= 0.62; out.legR *= 0.62 }
}

// 仰面躺平：手臂贴地张开，腿不能像 v1 那样往后弯，否则一条腿会陷进地里
const CORPSE_POSE: Pose = {
  torsoPitch: 0, headPitch: 0.12, headRoll: 0.35, armL: -3.0, armR: -0.15, armLz: 0.75, armRz: 1.0, legL: -0.02, legR: -0.12,
  wep: 0, wepZ: 0, glow: 0, fly: 0,
}

// ───────── 写实例 ─────────
const _base = new THREE.Matrix4(), _local = new THREE.Matrix4(), _out = new THREE.Matrix4()
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3()
let stFlash = 0, stDead = 0, stGlow = 1

/** 在当前敌人的身体坐标里放一个部位，返回实例序号 */
function put(s: Slot, px: number, py: number, pz: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number) {
  if (s.n >= s.cap || !s.mesh) return -1
  _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ'))
  _out.multiplyMatrices(_base, _local.compose(_p.set(px, py, pz), _q, _s.set(sx, sy, sz)))
  s.mesh.setMatrixAt(s.n, _out)
  s.state.setXYZ(s.n, stFlash, stDead, stGlow)
  return s.n++
}
const dye = (s: Slot, i: number, m: THREE.Color, t: THREE.Color) => {
  if (i < 0) return
  s.main!.setXYZ(i, m.r, m.g, m.b); s.trim!.setXYZ(i, t.r, t.g, t.b)
}
const sway = (s: Slot, i: number, phase: number, fly: number, legs: number) => { if (i >= 0) s.sway!.setXYZ(i, phase, fly, legs) }
/** 手的位置（身体坐标），写到 _v */
const hand = (x: number, y: number, z: number, rx: number, rz: number, hy: number, hz: number) => {
  _v.set(0, hy, hz).applyEuler(_e.set(rx, 0, rz, 'XYZ'))
  _v.x += x; _v.y += y; _v.z += z
}

const col = (c: string) => new THREE.Color(c)
/** 共用部位的染色和袍摆尺寸：长、宽、厚 */
const LOOK: Record<EnemyType, { trouser: THREE.Color; boot: THREE.Color; robe: THREE.Color; edge: THREE.Color; band: THREE.Color; skirt: V3; leg: V3 }> = {
  thug: { trouser: col(C.indigoDark), boot: col('#15161b'), robe: B.thug, edge: col(C.indigo), band: col(C.indigo), skirt: [0.42, 1.12, 1.08], leg: [1, 1, 1] },
  gunner: { trouser: col('#3a2417'), boot: col('#1d120c'), robe: B.gunner, edge: col(C.cinnabar), band: col(C.cinnabar), skirt: [0.8, 1.22, 1.24], leg: [1, 1, 1] },
  brute: { trouser: col('#2a2320'), boot: col('#2b3033'), robe: col('#24170d'), edge: col('#4a2c0c'), band: col(C.gold), skirt: [0.4, 1.42, 1.4], leg: [1.85, 1, 1.6] },
  hunter: { trouser: col('#0c0e17'), boot: col('#15161f'), robe: B.hunter, edge: col(C.silver), band: col(C.gold), skirt: [0.7, 1.0, 1.1], leg: [0.85, 1, 0.8] },
  bomber: { trouser: B.bomber, boot: B.bomber, robe: B.bomber, edge: B.bomber, band: B.bomber, skirt: [0, 0, 0], leg: [1, 1, 1] },
}

/** 画一个敌人。k 是倒下的程度：0 站着，1 躺平（只有尸体大于 0） */
function draw(S: Record<Key, Slot>, type: EnemyType, ps: Pose, phase: number, k: number) {
  const dead = stDead > 0, tw = ENEMIES[type].torsoW, L = LOOK[type]
  const lean = ps.torsoPitch, cl = Math.cos(lean), sl = Math.sin(lean)
  const hp = lean + ps.headPitch
  // 头部跟随躯干前倾
  const hy = 1.15 + cl * 0.53, hz = sl * 0.53
  const sh = 1.15 + cl * 0.31, sz = sl * 0.31, sx = 0.37 * tw
  const splay = dead ? 0.14 : 0
  const armRz = ps.armRz, armLz = -ps.armLz

  if (type === 'bomber') {
    put(S.pTorso, 0, 1.15, 0, lean, 0, 0, 1, 1, 1)
    put(S.pHead, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1)
    put(S.pLimb, -sx, sh, sz, ps.armL, 0, armLz, 1, 1, 1)
    put(S.pLimb, sx, sh, sz, ps.armR, 0, armRz, 1, 1, 1)
    put(S.pLimb, -0.13, 0.82, -sl * 0.3, ps.legL, 0, -splay - 0.06, 1.05, 1.24, 1.05)
    put(S.pLimb, 0.13, 0.82, -sl * 0.3, ps.legR, 0, splay + 0.06, 1.05, 1.24, 1.05)
    return
  }

  dye(S.leg, put(S.leg, -0.13 * tw, 0.82, 0, ps.legL, 0, -splay, L.leg[0], L.leg[1], L.leg[2]), L.trouser, L.boot)
  dye(S.leg, put(S.leg, 0.13 * tw, 0.82, 0, ps.legR, 0, splay, L.leg[0], L.leg[1], L.leg[2]), L.trouser, L.boot)
  // 袍摆挂在腰上：腰随躯干转动，袍摆只跟一小半。躺下时压扁，不然半截埋在地里
  const waist = 0.2, len = L.skirt[0]
  const i = put(S.skirt, 0, 1.15 - cl * waist, -sl * waist * (sl > 0 ? 0.35 : 1), lean * 0.3, 0, 0, L.skirt[1], len, L.skirt[2] * (1 - 0.42 * k))
  dye(S.skirt, i, L.robe, L.edge)
  sway(S.skirt, i, phase, ps.fly, ((Math.sin(ps.legL) - Math.sin(ps.legR)) * 0.5 * len * 1.15) / L.skirt[2])

  if (type === 'thug') {
    put(S.tTorso, 0, 1.15, 0, lean, 0, 0, 1, 1, 1)
    dye(S.head, put(S.head, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1), L.robe, L.band)
    put(S.tArm, -sx, sh, sz, ps.armL, 0, armLz, 1, 1, 1)
    put(S.tArm, sx, sh, sz, ps.armR, 0, armRz, 1, 1, 1)
    if (!dead) { hand(sx, sh, sz, ps.armR, armRz, -0.62, 0.07); put(S.tSword, _v.x, _v.y, _v.z, ps.wep, 0, ps.wepZ, 1, 1, 1) }
  } else if (type === 'gunner') {
    put(S.gTorso, 0, 1.15, 0, lean, 0, 0, 1, 1, 1)
    dye(S.head, put(S.head, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1), L.robe, L.band)
    // 倒下时斗笠脱落，正着落在头旁边的地上
    if (dead) put(S.gHat, 0.62 * k, hy + 0.28 * k, hz - 0.17 * k, (k * Math.PI) / 2, 0, 0, 1, 1, 1)
    else put(S.gHat, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1)
    // 躺下时两条宽袖都摊在身侧：举过头的话袖口会竖在半空
    if (dead) put(S.gArm, -sx, sh, sz, -0.1, 0, -0.7, 1, 1, 1)
    else put(S.gArm, -sx, sh, sz, ps.armL, 0, armLz, 1, 1, 1)
    put(S.gArm, sx, sh, sz, ps.armR, 0, armRz, 1, 1, 1)
    if (!dead) {
      const g = 0.85 + ps.glow * 0.2
      hand(sx, sh, sz, ps.armR, armRz, -0.68, 0.05); put(S.gPaper, _v.x, _v.y, _v.z, ps.wep - 0.25, 0, 0, g, g, g)
      hand(-sx, sh, sz, ps.armL, armLz, -0.68, 0.05); put(S.gPaper, _v.x, _v.y, _v.z, ps.wep - 0.25, 0.6, 0, 0.8, 0.8, 0.8)
    }
  } else if (type === 'brute') {
    put(S.bTorso, 0, 1.15, 0, lean, 0, 0, 1, 1, 1)
    put(S.bHead, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1)
    put(S.bArm, -sx, sh, sz, ps.armL, 0, armLz, 1, 1, 1)
    put(S.bArm, sx, sh, sz, ps.armR, 0, armRz, 1, 1, 1)
    if (!dead) { hand(sx, sh, sz, ps.armR, armRz, -0.7, 0.06); put(S.bHammer, _v.x, _v.y, _v.z, ps.wep, 0, ps.wepZ, 1, 1, 1) }
  } else {
    put(S.hTorso, 0, 1.15, 0, lean, 0, 0, 1, 1, 1)
    put(S.hHead, 0, hy, hz, hp, 0, ps.headRoll, 1, 1, 1)
    put(S.hArm, -sx, sh, sz, ps.armL, 0, armLz, 1, 1, 1)
    put(S.hArm, sx, sh, sz, ps.armR, 0, armRz, 1, 1, 1)
    // 披风挂在肩后；躺下时铺开垫在身下
    const cy = 0.3, cz = mix(-0.13, -0.09, k)
    sway(S.hCape, put(S.hCape, 0, 1.15 + cl * cy - sl * cz, sl * cy + cl * cz, lean * mix(0.75, 1, k), 0, 0.12 * k, 1 + 0.45 * k, 1, 1 - 0.8 * k), phase, ps.fly, 0)
    // 剑匣斜背；倒下时摔在身边
    const by = 0.2, bz = -0.36
    put(S.hBox, mix(0.02, 0.78, k), mix(1.15 + cl * by - sl * bz, 1.2, k), mix(sl * by + cl * bz, -0.085, k), lean, 0, mix(-0.62, 0.3, k), 1, 1, 1)
  }
}

export default function Enemies() {
  const slots = useMemo(makeSlots, [])
  const warm = useRef(0)
  const pose = useMemo<Pose>(() => ({ ...CORPSE_POSE }), [])

  useFrame(() => {
    const t = world.time
    for (const k of KEYS) slots[k].n = 0
    let n = 0
    for (const e of world.enemies) {
      if (!e.active || n >= CAP) continue
      poseFor(e, t, pose)
      const s = e.def.scale
      const wob = e.state === 'stun' ? Math.sin(t * 9) * 0.15 : 0
      _q.setFromEuler(_e.set(0, e.yaw + wob, 0, 'XYZ'))
      _base.compose(_p.set(e.x, e.y, e.z), _q, _s.set(s, s, s))
      stFlash = e.flash > 0 ? 1 : 0; stDead = 0; stGlow = pose.glow
      draw(slots, e.type, pose, e.id * 1.7, 0)
      n++
    }
    for (const c of world.corpses) {
      if (!c.active || n >= CAP) continue
      drawCorpse(slots, c, n)
      n++
    }
    for (const k of KEYS) {
      const s = slots[k], m = s.mesh
      if (!m) continue
      send(m, s.n, warm.current < 3)
      if (s.n === 0) continue
      sendAttr(s.state, s.n)
      if (s.main) sendAttr(s.main, s.n)
      if (s.trim) sendAttr(s.trim, s.n)
      if (s.sway) sendAttr(s.sway, s.n)
    }
    warm.current++
  }, -1)

  return (
    <>
      {KEYS.map((k) => (
        <instancedMesh
          key={k}
          ref={(m) => { slots[k].mesh = m; if (m) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage) }}
          args={[slots[k].geo, slots[k].mat, slots[k].cap]}
          count={0}
          frustumCulled={false}
        />
      ))}
    </>
  )
}

function drawCorpse(S: Record<Key, Slot>, c: Corpse, i: number) {
  const s = c.scale, k = Math.min(1, Math.max(0, -c.pitch / (Math.PI / 2)))
  _q.setFromEuler(_e.set(c.pitch, c.yaw, 0, 'YXZ'))
  _base.compose(_p.set(c.x, c.y + k * 0.17 * s, c.z), _q, _s.set(s, s, s))
  stFlash = 0; stDead = 1; stGlow = 0
  draw(S, c.type, CORPSE_POSE, i, k)
}
