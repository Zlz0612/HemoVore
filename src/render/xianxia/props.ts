// 第二、三关的障碍物，几何体全部由代码拼成。底座和 arena.ts 的碰撞盒同尺寸，长边方向见各函数说明。
import * as THREE from 'three'
import { ball, box, build, INK, lathe, plate, ring, swordParts, tube, type Part } from './kit'

const STONE = '#76868a', PALE = '#98a7a7', DEEP = '#4d5b60', WOOD = '#7a4c2a', DARK = '#4a2d1a', BRONZE = '#8a6a34', GOLD = '#c9983f', RED = '#8e2f22'
const Q = Math.PI / 2

/** 剑架：长边沿 X，4.8 × 1.0 米 */
export function swordRack() {
  const p: Part[] = [
    { g: box(4.8, 0.2, 1).translate(0, 0.1, 0), color: STONE },
    { g: box(4.6, 0.08, 0.8).translate(0, 0.24, 0), color: PALE },
    { g: box(4.5, 0.12, 0.16).translate(0, 1.22, 0), color: RED },
    { g: box(4.5, 0.1, 0.5).translate(0, 0.42, 0), color: DARK },
  ]
  for (const x of [-2.15, 0, 2.15]) {
    p.push({ g: box(0.18, 1.35, 0.2).translate(x, 0.9, 0), color: WOOD })
    p.push({ g: box(0.24, 0.12, 0.3).translate(x, 1.62, 0), color: GOLD })
    for (const s of [-1, 1]) p.push({ g: box(0.13, 0.85, 0.12).rotateX(s * 0.42).translate(x, 0.6, -s * 0.28), color: WOOD })
  }
  // 两面各靠一排剑，中间缺两把
  for (let i = 0; i < 12; i++) {
    if (i === 4 || i === 9) continue
    const s = i % 2 ? 1 : -1, x = -1.85 + i * 0.336
    if (Math.abs(x) < 0.12) continue
    for (const q of swordParts({ len: 1.02, w: 0.062, blade: i % 3 ? '#9fb0b8' : '#7d97a8', guard: GOLD, tassel: i % 3 === 0 ? RED : undefined }))
      p.push({ ...q, g: q.g.rotateX(s * 0.2).translate(x, 1.52, s * 0.31) })
  }
  return build(p)
}

/** 货垛：长边沿 Z，2.6 × 6 米，高 2.6。木箱摞两层，盖油布，用绳子捆住 */
export function cargo() {
  const p: Part[] = [{ g: box(2.6, 0.22, 6).translate(0, 0.11, 0), color: DARK }]
  for (let i = 0; i < 3; i++) {
    const z = -1.94 + i * 1.94
    p.push({ g: box(2.36, 1.02, 1.8).translate(0, 0.74, z), color: i === 1 ? '#875832' : WOOD })
    for (const s of [-1, 1]) {
      p.push({ g: box(0.06, 1.06, 0.16).translate(s * 1.2, 0.75, z + 0.76), color: BRONZE })
      p.push({ g: box(0.06, 1.06, 0.16).translate(s * 1.2, 0.75, z - 0.76), color: BRONZE })
      p.push({ g: box(0.07, 0.3, 0.3).translate(s * 1.21, 0.86, z), color: GOLD })
    }
  }
  // 油布：两层梯形截面，下沿盖过箱口
  p.push({ g: plate((s) => { s.moveTo(-1.3, 1.16); s.lineTo(1.3, 1.16); s.lineTo(1.24, 1.9); s.lineTo(0.86, 2.5); s.lineTo(-0.86, 2.5); s.lineTo(-1.24, 1.9) }, 5.86, 0, 1), color: '#7d6e50' })
  p.push({ g: plate((s) => { s.moveTo(-0.7, 2.46); s.lineTo(0.7, 2.46); s.lineTo(0.5, 2.6); s.lineTo(-0.5, 2.6) }, 5.2, 0, 1), color: '#8f7e5c' })
  for (const z of [-2.1, -0.7, 0.7, 2.1]) {
    p.push({ g: box(1.8, 0.07, 0.09).translate(0, 2.54, z), color: '#b79a62' })
    for (const s of [-1, 1]) {
      p.push({ g: box(0.07, 0.72, 0.09).rotateZ(s * 0.565).translate(s * 1.07, 2.2, z), color: '#b79a62' })
      p.push({ g: box(0.07, 1.7, 0.09).translate(s * 1.29, 1.08, z), color: '#b79a62' })
    }
  }
  // 封条
  for (const s of [-1, 1]) p.push({ g: box(0.04, 0.72, 0.34).translate(s * 1.33, 1.45, s * 1.4), color: INK.paper, glow: 0.35 })
  return build(p)
}

/** 篷车：长边沿 Z，2.6 × 6.4 米，高约 2.8 */
export function wagon() {
  const p: Part[] = [
    { g: box(1.9, 0.18, 4.6).translate(0, 0.98, -0.5), color: DARK },
    { g: box(2.06, 0.5, 4.4).translate(0, 1.3, -0.5), color: WOOD },
    { g: box(2.12, 0.08, 4.5).translate(0, 1.56, -0.5), color: RED },
    // 篷：半圆筒，前后各一道木箍
    { g: tube(1.06, 1.06, 3.9, 12).rotateX(Q).scale(1, 1.08, 1).translate(0, 1.6, -0.65), color: '#80745c' },
    { g: box(0.9, 0.12, 0.5).translate(0, 1.62, 1.55), color: WOOD },
  ]
  for (const z of [-2.62, -0.65, 1.32]) p.push({ g: ring(1.08, 0.05, 14, 4).scale(1, 1.08, 1).translate(0, 1.6, z), color: GOLD })
  for (const s of [-1, 1]) {
    // 车辕搭在地上
    p.push({ g: box(0.14, 0.14, 2.1).rotateX(0.42).translate(s * 0.62, 0.62, 2.3), color: WOOD })
    for (const z of [-1.9, 0.8]) {
      p.push({ g: ring(0.68, 0.085, 16, 5).rotateY(Q).translate(s * 1.17, 0.76, z), color: DARK })
      p.push({ g: tube(0.17, 0.17, 0.26, 8).rotateZ(Q).translate(s * 1.17, 0.76, z), color: GOLD })
      for (let k = 0; k < 4; k++) p.push({ g: box(0.07, 1.32, 0.08).rotateX((k * Math.PI) / 4).translate(s * 1.17, 0.76, z), color: WOOD })
    }
  }
  // 车头挂一盏灯
  p.push({ g: box(0.05, 0.05, 0.6).translate(0.7, 2.3, 1.55), color: DARK }, { g: ball(0.19, 8, 6).scale(1, 1.15, 1).translate(0.7, 2.02, 1.78), color: '#ffb35c', glow: 2.0 })
  return build(p)
}

/** 封印石匣：2.4 × 2.4 米，高 2.2。四面锁链交叉，中间贴符 */
export function sealBox() {
  const p: Part[] = [
    { g: box(2.4, 0.26, 2.4).translate(0, 0.13, 0), color: DEEP },
    { g: box(2.1, 1.5, 2.1).translate(0, 1.0, 0), color: STONE },
    { g: box(2.3, 0.24, 2.3).translate(0, 1.84, 0), color: PALE },
    { g: tube(0.75, 1.5, 0.26, 4).rotateY(Math.PI / 4).translate(0, 2.08, 0), color: STONE },
    { g: ball(0.17, 8, 6).translate(0, 2.24, 0), color: GOLD },
  ]
  for (let f = 0; f < 4; f++) {
    const add = (g: THREE.BufferGeometry, color: string, glow = 0) => p.push({ g: g.rotateY(f * Q), color, glow })
    for (const s of [-1, 1]) add(box(0.11, 2.3, 0.08).rotateZ(s * 0.93).translate(0, 1.0, 1.09), BRONZE)
    add(box(0.5, 0.86, 0.05).translate(0, 1.02, 1.16), INK.paper, 0.45)
    add(box(0.1, 0.56, 0.06).translate(0, 1.02, 1.17), INK.cinnabar, 0.5)
    add(box(0.3, 0.09, 0.06).translate(0, 1.18, 1.17), INK.cinnabar, 0.5)
    add(box(0.2, 1.56, 0.2).translate(1.0, 1.0, 1.0), BRONZE)
  }
  return build(p)
}

export const BELL_Y = 4.75
/** 钟楼（不含钟）：底座 3 × 3 米，高约 7.6 */
export function belfry() {
  const p: Part[] = [
    { g: box(3.4, 0.34, 3.4).translate(0, 0.17, 0), color: DEEP },
    { g: box(3, 0.4, 3).translate(0, 0.54, 0), color: STONE },
    { g: box(2.8, 0.1, 2.8).translate(0, 0.79, 0), color: PALE },
    { g: box(2.5, 0.2, 0.2).translate(0, BELL_Y + 0.1, 0), color: DARK },
    // 攒尖顶：四个角往外挑
    { g: lathe([[2.62, 5.5], [2.5, 5.56], [1.75, 5.95], [0.95, 6.6], [0.3, 7.25], [0.001, 7.3]], 4).rotateY(Math.PI / 4), color: '#51656b' },
    { g: lathe([[0.001, 5.42], [2.5, 5.42], [2.62, 5.5]], 4).rotateY(Math.PI / 4), color: RED },
    { g: lathe([[0.2, 7.2], [0.3, 7.32], [0.12, 7.5], [0.2, 7.66], [0.001, 7.95]], 8), color: GOLD },
  ]
  for (const x of [-1.15, 1.15]) for (const z of [-1.15, 1.15]) {
    p.push({ g: tube(0.15, 0.17, 4.6, 8).translate(x, 3.1, z), color: RED }, { g: tube(0.24, 0.28, 0.2, 8).translate(x, 0.92, z), color: PALE })
    const s = Math.sign(x), t = Math.sign(z) // 戗脊和翘起的角
    p.push({ g: box(0.13, 0.16, 1.4).rotateX(0.5).translate(0, 5.86, 1.75).rotateY(Math.atan2(s, t)), color: '#a5b2b0' })
    p.push({ g: box(0.16, 0.42, 0.16).rotateX(-0.5).translate(0, 5.72, 2.62).rotateY(Math.atan2(s, t)), color: GOLD })
  }
  for (let f = 0; f < 4; f++) {
    p.push({ g: box(2.5, 0.24, 0.18).translate(0, 5.26, 1.15).rotateY(f * Q), color: RED })
    p.push({ g: box(2.5, 0.07, 0.2).translate(0, 5.08, 1.15).rotateY(f * Q), color: GOLD })
  }
  return build(p)
}
/** 铜钟：挂点在原点，钟口在 y = -2.5。发光的铭文带平时很暗，敲响时提亮 */
export function bell() {
  const p: Part[] = [
    { g: ring(0.17, 0.06, 10, 5).translate(0, -0.12, 0), color: GOLD },
    { g: lathe([[0.001, -0.26], [0.42, -0.3], [0.66, -0.48], [0.74, -0.9], [0.8, -1.6], [0.92, -2.2], [1.06, -2.5], [0.94, -2.5], [0.74, -1.9], [0.001, -0.9]], 20), color: BRONZE },
    { g: ring(0.755, 0.03, 20, 4).rotateX(Q).translate(0, -0.82, 0), color: GOLD },
    { g: ring(0.83, 0.045, 20, 4).rotateX(Q).translate(0, -1.62, 0), color: '#ffcf78', glow: 0.5 },
    { g: ring(1.03, 0.055, 20, 4).rotateX(Q).translate(0, -2.44, 0), color: '#ffcf78', glow: 0.5 },
  ]
  for (let r = 0; r < 2; r++) for (let i = 0; i < 12; i++) p.push({ g: ball(0.055, 5, 4).translate(0, -1.04 - r * 0.27, 0.77 + r * 0.03).rotateY((i / 12) * Math.PI * 2), color: GOLD })
  return build(p)
}

export const ORB_Y = 6.4
/** 灵炉：八角台（半宽 3）加三足大鼎，高约 4.6。浑天仪另画，会转 */
export function furnace() {
  const oct = (r: number, h: number, y: number) => tube(r, r + 0.06, h, 8).rotateY(Math.PI / 8).translate(0, y + h / 2, 0)
  const p: Part[] = [
    { g: oct(3.45, 0.4, 0), color: DEEP }, { g: oct(3.1, 0.4, 0.4), color: STONE }, { g: oct(2.75, 0.14, 0.8), color: PALE },
    { g: lathe([[1.1, 1.75], [1.75, 1.95], [2.15, 2.5], [2.2, 3.1], [1.95, 3.55], [1.85, 3.8], [2.2, 3.95], [2.25, 4.15], [1.95, 4.15], [1.6, 3.6], [0.001, 3.4]], 24), color: BRONZE },
    { g: tube(1.62, 1.62, 0.06, 24).translate(0, 3.72, 0), color: '#b9c98a', glow: 0.9 },
    { g: ring(2.22, 0.07, 28, 5).rotateX(Q).translate(0, 2.72, 0), color: GOLD },
    { g: ring(2.19, 0.045, 28, 4).rotateX(Q).translate(0, 3.12, 0), color: '#cfe098', glow: 0.6 },
    { g: ring(2.22, 0.09, 28, 5).rotateX(Q).translate(0, 4.08, 0), color: GOLD },
  ]
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2
    p.push({ g: lathe([[0.3, 0.9], [0.24, 1.2], [0.27, 1.8], [0.42, 2.3], [0.001, 2.5]], 8).translate(0, 0, 1.5).rotateY(a), color: BRONZE })
    p.push({ g: ring(0.38, 0.08, 12, 5).translate(0, 2.62, 2.3).rotateY(a), color: GOLD })
  }
  for (let i = 0; i < 8; i++) { // 炉身的开光：八片微亮的灵窗
    const a = ((i + 0.5) / 8) * Math.PI * 2
    p.push({ g: box(0.62, 0.2, 0.08).translate(0, 2.92, 2.17).rotateY(a), color: '#cfe098', glow: 0.6 })
    p.push({ g: box(0.34, 0.5, 0.34).translate(0, 1.05, 2.75).rotateY(a), color: PALE })
  }
  for (const s of [-1, 1]) p.push({ g: ring(0.42, 0.1, 12, 5).rotateY(Q).translate(s * 2.05, 4.5, 0), color: BRONZE })
  return build(p)
}
/** 浑天仪的一道环，半径 r，带刻度 */
export function armillary(r: number) {
  const p: Part[] = [{ g: ring(r, 0.075, 40, 5), color: GOLD }, { g: ring(r - 0.1, 0.025, 40, 4), color: '#d8e6ae', glow: 0.9 }]
  for (let i = 0; i < 12; i++) p.push({ g: box(0.1, 0.26, 0.2).translate(0, r, 0).rotateZ((i / 12) * Math.PI * 2), color: i % 3 ? BRONZE : '#eaf7c8', glow: i % 3 ? 0 : 1.1 })
  return build(p)
}
