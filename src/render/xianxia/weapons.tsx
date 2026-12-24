// 八把法宝。约定同 weaponMeshes.tsx：几何体从握持点（原点）沿 -Y 伸出，长度单位和原版一致，
// 每把的 Y 范围对着原版量过，避免看起来打得到、实际打不到。
// 刀、刺、镰先在 XY 平面画轮廓，再 rotateY(PI/2)：轮廓的 -X 一侧转到 +Z，也就是刃口朝前。
import { useMemo } from 'react'
import * as THREE from 'three'
import type { WeaponId } from '../../game/weapons'
import { INK, ball, box, build, cone, lathe, makeCloth, plate, ring, tube, type Part, type V3 } from './kit'

/** 右手持握、按当前武器切换可见的部件（爪和索另外处理） */
export const HELD: WeaponId[] = ['blade', 'fangs', 'maul', 'scythe', 'lance', 'cannon']

// ───────── 这里专用的形状 ─────────
/** 去掉平滑法线，拼合时会按面重新计算，得到硬朗的切面 */
export const facet = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g
  if (n !== g) g.dispose()
  n.deleteAttribute('normal')
  return n
}

/** 沿曲线渐细的管子：爪、角、绳。r 按 0~1 的进度给半径 */
export function taper(pts: V3[], r: (u: number) => number, seg = 8, sides = 6) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
  const f = curve.computeFrenetFrames(seg, false)
  const pos: number[] = [], idx: number[] = []
  const c = new THREE.Vector3()
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, rad = Math.max(0.0005, r(u))
    curve.getPointAt(u, c)
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, cs = Math.cos(a) * rad, sn = Math.sin(a) * rad
      const N = f.normals[i], B = f.binormals[i]
      pos.push(c.x + N.x * cs + B.x * sn, c.y + N.y * cs + B.y * sn, c.z + N.z * cs + B.z * sn)
    }
  }
  const w = sides + 1
  for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) {
    const a = i * w + j, b = a + w
    idx.push(a, a + 1, b, b, a + 1, b + 1)
  }
  // 粗的一头封口，免得从后面看穿
  const cap = pos.length / 3
  curve.getPointAt(0, c); pos.push(c.x, c.y, c.z)
  for (let j = 0; j < sides; j++) idx.push(cap, j + 1, j)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** 轮廓画在 XY、刃口朝 -X 的薄片，转到刃口朝 +Z */
const edgeOn = (g: THREE.BufferGeometry) => g.rotateY(Math.PI / 2)
/** 圆弧线（云纹、符纹），平躺在 XY 平面 */
const arc = (r: number, t: number, from: number, to: number, seg = 8) => new THREE.TorusGeometry(r, t, 4, seg, to - from).rotateZ(from)

// 场景光很亮，亮金直接用会发白，这里压深一档
const GOLD = '#a06a14'

// ───────── 八把法宝 ─────────
/** 玄阴爪：原点是手的末端，三根弯爪套在指套上 */
function claw(): Part[] {
  const out: Part[] = [
    // 护手甲片，盖住爪根
    { g: ball(0.115, 8, 6).scale(1.15, 0.5, 0.8).translate(0, 0, 0.03), color: '#141a26' },
    { g: ball(0.042, 6, 5).translate(0, 0.012, 0.115), color: '#4fe0c0', glow: 2.6 },
  ]
  for (const x of [-0.09, 0, 0.09]) {
    const s = x * 1.5
    out.push(
      { g: taper([[x, 0.02, 0.07], [x + s * 0.12, -0.1, 0.12]], (u) => 0.05 - u * 0.006, 2, 6), color: '#7c5418' },
      { g: taper([[x + s * 0.08, -0.06, 0.105], [x + s * 0.4, -0.2, 0.145], [x + s * 0.7, -0.34, 0.1], [x + s * 0.75, -0.465, 0]], (u) => 0.042 * (1 - u) ** 0.7, 7, 5), color: '#12c49c', glow: 1.7 },
    )
  }
  return out
}

/** 斩灵刀：宽背大刀，刀背穿三只环，刃口月白 */
function blade(): Part[] {
  const body = plate((s) => {
    s.moveTo(0.09, -0.36)
    s.lineTo(0.17, -1.86)
    s.quadraticCurveTo(0.27, -2.12, 0.2, -2.3)
    s.quadraticCurveTo(0.09, -2.42, 0.07, -2.72)
    s.quadraticCurveTo(-0.24, -2.46, -0.29, -1.95)
    s.quadraticCurveTo(-0.25, -1.1, -0.1, -0.36)
  }, 0.05, 0.02, 8)
  const edge = plate((s) => {
    s.moveTo(0.08, -2.77)
    s.quadraticCurveTo(-0.31, -2.5, -0.36, -1.95)
    s.quadraticCurveTo(-0.32, -1.1, -0.14, -0.42)
    s.lineTo(-0.1, -0.5)
    s.quadraticCurveTo(-0.22, -1.15, -0.25, -1.95)
    s.quadraticCurveTo(-0.2, -2.38, 0.08, -2.77)
  }, 0.04, 0, 10)
  const out: Part[] = [
    { g: edgeOn(body), color: '#26324a' },
    { g: edgeOn(edge), color: '#a9cdf5', glow: 2.3 },
    // 握把、护手、柄首
    { g: tube(0.05, 0.055, 0.4, 8).translate(0, -0.13, 0), color: '#1a1420' },
    { g: box(0.15, 0.07, 0.42).translate(0, -0.35, 0.02), color: GOLD },
    { g: ball(0.07, 6, 5).scale(1, 0.8, 1).translate(0, 0.06, 0), color: GOLD },
    // 刀背的金脊
    { g: edgeOn(plate((s) => { s.moveTo(0.06, -0.38); s.lineTo(0.12, -0.38); s.lineTo(0.2, -1.84); s.lineTo(0.13, -1.84) }, 0.08, 0, 1)), color: INK.darkGold },
  ]
  // 刀背环：圆心贴着刀背，里半圈穿过刀身
  for (const y of [-0.85, -1.2, -1.55]) out.push({ g: ring(0.09, 0.022, 10, 5).rotateY(0.6).translate(0, y, -0.145 + (y + 0.36) * 0.053), color: GOLD })
  // 刀面云纹：两侧都露出一点
  for (const [y, r] of [[-1.95, 0.1], [-1.62, 0.075]] as const) {
    out.push({ g: edgeOn(arc(r, 0.03, 0.4, 5.2, 9).scale(1, 1, 1.9)).translate(0, y, 0.02), color: '#7fb0ee', glow: 1.7 })
  }
  return out
}

/** 双蛟刺：蛟首吐刃。蛟首左右对称，刃略向外撇，左手靠镜像 */
function fangs(): Part[] {
  const fang = plate((s) => {
    s.moveTo(0.1, -0.42)
    s.quadraticCurveTo(0.17, -0.92, -0.16, -1.37)
    s.quadraticCurveTo(-0.12, -0.85, -0.12, -0.42)
  }, 0.05, 0.015, 8)
  const edge = plate((s) => {
    s.moveTo(-0.17, -1.4)
    s.quadraticCurveTo(-0.18, -0.85, -0.17, -0.5)
    s.lineTo(-0.07, -0.46)
    s.quadraticCurveTo(-0.08, -0.9, -0.17, -1.4)
  }, 0.05, 0, 8)
  const out: Part[] = [
    { g: edgeOn(fang).rotateZ(0.05), color: '#0f7a34', glow: 0.9 },
    { g: edgeOn(edge).rotateZ(0.05), color: '#4fdc62', glow: 2.3 },
    { g: tube(0.055, 0.06, 0.3, 7).translate(0, -0.08, 0), color: '#1c1512' },
    // 蛟首：额、吻、下颌
    { g: facet(ball(0.17, 7, 5)).scale(0.95, 0.95, 1.05).translate(0, -0.3, 0), color: '#0f4a33' },
    { g: facet(tube(0.12, 0.075, 0.34, 6)).scale(0.95, 1, 0.9).rotateX(-0.12).translate(0, -0.47, 0.1), color: '#14583c' },
    { g: facet(tube(0.09, 0.05, 0.26, 5)).rotateX(0.2).translate(0, -0.45, -0.11), color: '#0c3a28' },
    { g: facet(ball(0.06, 5, 4)).scale(1.2, 0.8, 1).translate(0, -0.63, 0.15), color: GOLD },
    // 眉骨到鼻梁一道金脊
    { g: facet(cone(0.045, 0.34, 4)).translate(0, -0.36, 0.19).rotateX(-0.02), color: GOLD },
  ]
  for (const s of [-1, 1]) out.push(
    { g: taper([[s * 0.09, -0.26, -0.1], [s * 0.2, -0.14, -0.2], [s * 0.22, 0.02, -0.34]], (u) => 0.045 * (1 - u * 0.9), 5, 5), color: GOLD },
    { g: ball(0.036, 5, 4).translate(s * 0.13, -0.36, 0.06), color: '#ffe27a', glow: 2.6 },
  )
  return out
}

/** 镇岳锤：八棱山石锤头，箍金，前端立着小山 */
function maul(): Part[] {
  const oct = (w: number, h: number, c: number, depth: number, bevel: number) => plate((s) => {
    const x = w / 2, y = h / 2
    s.moveTo(-x + c, -y); s.lineTo(x - c, -y); s.lineTo(x, -y + c); s.lineTo(x, y - c)
    s.lineTo(x - c, y); s.lineTo(-x + c, y); s.lineTo(-x, y - c); s.lineTo(-x, -y + c)
  }, depth, bevel, 1)
  const Y = -2.9
  const stone = '#4c5552', dark = '#39413f'
  const out: Part[] = [
    { g: tube(0.08, 0.1, 2.7, 8).translate(0, -1.1, 0), color: '#2b1a12' },
    { g: ball(0.12, 6, 5).translate(0, 0.16, 0), color: GOLD },
    { g: tube(0.2, 0.16, 0.22, 8).translate(0, -2.18, 0), color: GOLD },
    { g: facet(oct(1.02, 1.06, 0.26, 1.36, 0.13)).translate(0, Y, 0), color: stone },
    { g: oct(1.36, 1.4, 0.36, 0.17, 0.02).translate(0, Y, 0.5), color: GOLD },
    { g: oct(1.36, 1.4, 0.36, 0.17, 0.02).translate(0, Y, -0.5), color: GOLD },
    // 前端的山形
    { g: facet(cone(0.4, 0.72, 5)).rotateX(Math.PI).translate(0, Y - 0.92, 0.02), color: dark },
    { g: facet(cone(0.28, 0.5, 4)).rotateX(Math.PI).translate(0.12, Y - 0.8, 0.27), color: stone },
    { g: facet(cone(0.28, 0.46, 5)).rotateX(Math.PI).translate(-0.12, Y - 0.78, -0.27), color: stone },
  ]
  // 符纹：两侧是山形三竖一横，两个锤面各一圈
  const rune = '#f0cf6a'
  for (const s of [-1, 1]) {
    const x = s * 0.645
    out.push(
      { g: box(0.06, 0.62, 0.075).translate(x, Y - 0.02, 0), color: rune, glow: 1.9 },
      { g: box(0.06, 0.36, 0.07).translate(x, Y + 0.1, 0.22), color: rune, glow: 1.9 },
      { g: box(0.06, 0.36, 0.07).translate(x, Y + 0.1, -0.22), color: rune, glow: 1.9 },
      { g: box(0.06, 0.07, 0.51).translate(x, Y + 0.28, 0), color: rune, glow: 1.9 },
      { g: ring(0.3, 0.035, 8, 4).rotateZ(Math.PI / 8).translate(0, Y, s * 0.81), color: rune, glow: 1.9 },
      { g: facet(ball(0.13, 4, 2)).scale(1, 1, 0.5).translate(0, Y, s * 0.81), color: rune, glow: 1.9 },
    )
  }
  return out
}

/** 摄魂镰：刃从杆头伸向 -Z（和原版一致），内弧开刃 */
function scythe(): Part[] {
  const Y = -4.0
  const body = plate((s) => {
    s.moveTo(-0.3, 0.14)
    s.quadraticCurveTo(0.1, 0.5, 0.8, 0.46)
    s.quadraticCurveTo(2.15, 0.3, 2.66, -1.06)
    s.quadraticCurveTo(1.75, -0.08, 0.6, -0.16)
    s.quadraticCurveTo(0.1, -0.2, -0.22, -0.26)
  }, 0.06, 0.025, 12)
  const edge = plate((s) => {
    s.moveTo(2.7, -1.12)
    s.quadraticCurveTo(1.8, -0.21, 0.6, -0.27)
    s.quadraticCurveTo(0.25, -0.28, 0.05, -0.32)
    s.quadraticCurveTo(0.25, -0.16, 0.6, -0.12)
    s.quadraticCurveTo(1.75, -0.02, 2.7, -1.12)
  }, 0.05, 0, 12)
  // 刃背上翘的三个尖，剪影更凶
  const barbs = plate((s) => {
    s.moveTo(0.35, 0.42); s.quadraticCurveTo(0.62, 0.56, 0.72, 0.82); s.quadraticCurveTo(0.86, 0.56, 1.1, 0.42)
    s.quadraticCurveTo(1.3, 0.48, 1.42, 0.66); s.quadraticCurveTo(1.5, 0.4, 1.7, 0.2)
    s.lineTo(1.0, 0.2)
  }, 0.05, 0, 5)
  const put = (g: THREE.BufferGeometry) => edgeOn(g).translate(0, Y, 0)
  return [
    { g: put(body), color: '#33194f' },
    { g: put(barbs), color: '#251138' },
    { g: put(edge), color: '#e873f2', glow: 2.1 },
    // 刃面的魂纹
    { g: put(arc(0.13, 0.03, 0.3, 5.4, 10).scale(1, 1, 2.2).translate(0.6, 0.14, 0)), color: '#c65ae0', glow: 1.7 },
    { g: put(arc(1.3, 0.026, 0.62, 1.5, 9).scale(1, 1, 2.4).translate(0.85, -1.1, 0)), color: '#c65ae0', glow: 1.7 },
    { g: tube(0.065, 0.075, 4.5, 7).translate(0, -1.8, 0), color: '#1b1228' },
    { g: facet(ball(0.1, 6, 4)).translate(0, 0.4, 0), color: GOLD },
    { g: facet(cone(0.12, 0.35, 5)).rotateX(Math.PI).translate(0, -4.42, 0), color: GOLD },
    { g: tube(0.13, 0.13, 0.16, 8).translate(0, -3.5, 0), color: GOLD },
    { g: tube(0.105, 0.105, 0.08, 8).translate(0, -3.2, 0), color: GOLD },
    { g: tube(0.105, 0.105, 0.08, 8).translate(0, -0.45, 0), color: GOLD },
    // 杆头的摄魂珠
    { g: facet(ball(0.19, 6, 4)).translate(0, Y, 0.06), color: '#f08cff', glow: 2.0 },
    { g: ring(0.23, 0.045, 12, 5).rotateY(Math.PI / 2).translate(0, Y, 0.06), color: GOLD },
  ]
}

/** 青冥枪：尖端 y=-6.1 和原版一致 */
function lance(): Part[] {
  const head = '#1273d8'
  const out: Part[] = [
    { g: tube(0.075, 0.085, 4.95, 7).translate(0, -2.28, 0), color: '#14233f' },
    { g: facet(ball(0.12, 6, 4)).translate(0, 0.2, 0), color: '#5f717e' },
    // 四棱枪头：菱形截面，压扁
    { g: facet(lathe([[0.001, -1.32], [0.13, -0.86], [0.25, -0.38], [0.1, 0], [0.09, 0.08]], 4)).scale(0.42, 1, 1).translate(0, -4.78, 0), color: head, glow: 1.5 },
    { g: facet(lathe([[0.001, -1.2], [0.085, -0.8], [0.13, -0.38], [0.001, -0.06]], 4)).scale(1, 1, 0.55).translate(0, -4.78, 0), color: '#7cc4ff', glow: 2.0 },
    // 枪头底座
    { g: lathe([[0.09, -0.12], [0.17, -0.02], [0.13, 0.1], [0.16, 0.2], [0.09, 0.28]], 8).translate(0, -4.66, 0), color: '#5f717e' },
    // 杆上的灵纹箍
    { g: tube(0.105, 0.105, 0.09, 7).translate(0, -3.2, 0), color: head, glow: 1.7 },
    { g: tube(0.105, 0.105, 0.09, 7).translate(0, -2.0, 0), color: head, glow: 1.7 },
    { g: tube(0.11, 0.11, 0.1, 7).translate(0, -0.5, 0), color: '#5f717e' },
  ]
  // 青缨：两层缨穗从底座往握把方向披散，里层短而密，外层长短错开
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), out1 = k % 2 === 0
    const l = out1 ? 0.92 + (k % 4) * 0.06 : 0.62, e = out1 ? 0.34 : 0.2
    out.push({ g: taper([[c * 0.08, -4.44, s * 0.08], [c * e * 0.75, -4.3, s * e * 0.75], [c * e, -4.4 + l * 0.6, s * e], [c * e * 0.92, -4.4 + l, s * e * 0.92]], (u) => 0.035 + Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.06 - u * 0.03, 5, 4), color: out1 ? '#07786f' : '#064a5c', glow: out1 ? 0.5 : 0.2 })
  }
  return out
}

/** 噬灵葫芦：底座扣在手上，嘴朝 -Y（发射方向），嘴的位置对应原版炮口 */
function cannon(): Part[] {
  const cord = '#5b3a8c'
  const out: Part[] = [
    // 葫芦身：轮廓从底到嘴，整体翻转后嘴朝下
    { g: lathe([[0.001, 0.02], [0.22, 0.04], [0.38, 0.16], [0.44, 0.34], [0.4, 0.52], [0.26, 0.66], [0.17, 0.73], [0.2, 0.8], [0.28, 0.9], [0.285, 1.0], [0.21, 1.1], [0.12, 1.16]], 14).rotateX(Math.PI), color: '#6b6a12', glow: 0.1 },
    // 手托
    { g: lathe([[0.001, -0.16], [0.22, -0.16], [0.26, -0.04], [0.35, 0.08], [0.39, 0.18], [0.3, 0.18], [0.001, 0.06]], 10).rotateX(Math.PI), color: '#4a2a10' },
    // 嘴的金口和里面的灵光
    { g: ring(0.14, 0.05, 14, 6).rotateX(Math.PI / 2).translate(0, -1.21, 0), color: GOLD },
    { g: tube(0.13, 0.115, 0.09, 12, true).translate(0, -1.17, 0), color: GOLD },
    { g: ball(0.115, 8, 6).scale(1, 1.25, 1).translate(0, -1.23, 0), color: '#d6f58a', glow: 3.4 },
    // 腰绳
    { g: ring(0.19, 0.05, 14, 6).rotateX(Math.PI / 2).translate(0, -0.72, 0), color: cord },
    { g: ring(0.195, 0.035, 14, 5).rotateX(Math.PI / 2).translate(0, -0.79, 0), color: GOLD },
    { g: ball(0.075, 6, 5).translate(0, -0.74, 0.22), color: cord },
  ]
  // 绳头两条穗子
  for (const s of [-1, 1]) out.push(
    { g: taper([[s * 0.02, -0.74, 0.25], [s * 0.12, -0.6, 0.42], [s * 0.16, -0.4, 0.5]], (u) => 0.026 - u * 0.006, 5, 4), color: cord },
    { g: facet(cone(0.075, 0.22, 5)).rotateX(-0.35).translate(s * 0.16, -0.32, 0.525), color: '#8a5fd0', glow: 0.5 },
  )
  // 大肚上的符纹：一圈菱形灵眼，上下各一道短横，俯视和侧视都看得到
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * Math.PI * 2
    out.push(
      { g: facet(ball(0.075, 4, 2)).scale(0.8, 1.25, 0.35).translate(0, -0.35, 0.435).rotateY(a), color: '#cdf07a', glow: 2.0 },
      { g: box(0.13, 0.03, 0.03).rotateX(0.45).translate(0, -0.19, 0.395).rotateY(a), color: '#cdf07a', glow: 1.6 },
      { g: box(0.13, 0.03, 0.03).rotateX(-0.45).translate(0, -0.51, 0.405).rotateY(a), color: '#cdf07a', glow: 1.6 },
    )
  }
  return out
}

/**
 * 缚灵索的一段：半径 1、高 1，由 writeWhip 缩放（甩出时细长，垂下时很短），首尾相接。
 * 两节互相垂直的链环套着一根发光的芯，拉长或压短都连得上。
 */
function whipLink() {
  const link = () => new THREE.TorusGeometry(0.72, 0.26, 5, 10).scale(1, 0.4, 1)
  return build([
    { g: tube(0.34, 0.34, 1.04, 5), color: '#a36bff', glow: 2.4 },
    { g: link().translate(0, -0.24, 0), color: '#4a2a86', glow: 0.8 },
    { g: link().rotateY(Math.PI / 2).translate(0, 0.24, 0), color: '#6d42c0', glow: 0.8 },
  ])
}

/** 每把一个几何体、共用一种材质，所以每把只占一次绘制 */
export function useArmory() {
  return useMemo(() => {
    const mat: THREE.Material = makeCloth({ roughness: 0.42, metalness: 0.12, rim: [0.12, 0.2, 0.24], rimPower: 2.8, ambient: 0.16 }).m
    const geo: Partial<Record<WeaponId, THREE.BufferGeometry>> = {
      claw: build(claw()), blade: build(blade()), fangs: build(fangs()), maul: build(maul()),
      scythe: build(scythe()), lance: build(lance()), cannon: build(cannon()),
    }
    return { geo, mat, whipGeo: whipLink() as THREE.BufferGeometry, whipMat: mat }
  }, [])
}
export type Armory = ReturnType<typeof useArmory>

/** 一件法宝的网格。side：1 = 右手，-1 = 左手（爪和双蛟刺左右镜像） */
export function Relic({ id, A, side = 1 }: { id: WeaponId; A: Armory; side?: 1 | -1 }) {
  const g = A.geo[id]
  return g ? <mesh geometry={g} material={A.mat} scale-x={side} /> : null
}
