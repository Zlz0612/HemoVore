// 三关的地面：石板、条石、中央阵图（镇魔阵 / 引雷阵 / 周天星图），以及天枢台的崖壁和灵脉。
// 全部用 Canvas 和着色器画，没有外部贴图。
import { Suspense, use, useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PYLONS, type ArenaDef, type Rect } from '../../game/arena'
import { THEME } from '../../theme'
import { mulberry32 } from '../layout'
import { shared } from '../materials'
import { CLOUD_Y, cloudGlsl } from './Backdrop'
import type { V3 } from './kit'
import { v3, type Look } from './looks'
import { canvasTex } from './sceneKit'

const TAU = Math.PI * 2
type Ctx = CanvasRenderingContext2D
type Rnd = () => number

/** 一块青石的颜色：同一色相里深浅不一，偶尔偏绿（苔） */
const slate = (rnd: Rnd, lift = 0) => `hsl(${192 + rnd() * 14}, ${8 + rnd() * 5}%, ${24 + lift + rnd() * 5.5}%)`

function grain(c: Ctx, w: number, h: number, rnd: Rnd, amp: number) {
  const img = c.getImageData(0, 0, w, h), d = img.data
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * amp; d[i] += n; d[i + 1] += n; d[i + 2] += n }
  c.putImageData(img, 0, 0)
}
function crack(c: Ctx, x: number, y: number, len: number, rnd: Rnd) {
  c.beginPath(); c.moveTo(x, y)
  let a = rnd() * TAU
  for (let k = 0; k < 6; k++) { a += (rnd() - 0.5) * 1.3; x += Math.cos(a) * len / 6; y += Math.sin(a) * len / 6; c.lineTo(x, y) }
  c.stroke()
}

/** 错缝石板，四边连续。w × h 是一块石板的像素尺寸 */
function slabs(size: number, w: number, h: number, seed: number, lift: number) {
  return canvasTex(size, size, (c) => {
    const rnd = mulberry32(seed)
    c.fillStyle = '#1b2427'; c.fillRect(0, 0, size, size)
    const rows = size / h, cols = size / w
    for (let j = 0; j < rows; j++) {
      const off = (j % 2) * w * 0.5
      for (let i = 0; i < cols; i++) {
        const col = slate(rnd, lift)
        for (const wrap of [0, -size]) { // 跨边的那块画两次
          const x = i * w + off + wrap, y = j * h, g = 2.5
          if (x > size || x + w < 0) continue
          c.fillStyle = col; c.fillRect(x + g, y + g, w - g * 2, h - g * 2)
          c.fillStyle = 'rgba(190,215,215,.13)'; c.fillRect(x + g, y + g, w - g * 2, 2.5); c.fillRect(x + g, y + g, 2.5, h - g * 2)
          c.fillStyle = 'rgba(0,0,0,.26)'; c.fillRect(x + g, y + h - g - 3, w - g * 2, 3); c.fillRect(x + w - g - 3, y + g, 3, h - g * 2)
        }
      }
    }
    // 石缝里的苔和细裂纹
    for (let k = 0; k < 46; k++) {
      const y = Math.floor(rnd() * rows) * h, x = 40 + rnd() * (size - 80)
      c.fillStyle = `rgba(62,96,70,${0.10 + rnd() * 0.16})`
      c.beginPath(); c.ellipse(x, Math.max(8, y), 10 + rnd() * 28, 3 + rnd() * 5, 0, 0, TAU); c.fill()
    }
    c.strokeStyle = 'rgba(10,16,18,.5)'; c.lineWidth = 1.4
    for (let k = 0; k < 12; k++) crack(c, 60 + rnd() * (size - 120), 60 + rnd() * (size - 120), 50 + rnd() * 70, rnd)
    grain(c, size, size, rnd, 13)
  })
}

// ───────── 镇魔阵 ─────────
// 布局对准原来的两圈装饰环（9~9.6、14~14.3）。图案是自己设计的：八方镇符用锁链拴住中央的阵眼，
// 外圈算筹计数，一道裂痕穿过整个阵——封印已经松动。
const R = 15.4, PX = 2048
const S = PX / (R * 2)

/** 用同一套笔画画两遍：石面上的刻痕，和发光遮罩（R 阵骨、G 符文、B 阵眼） */
function formationLines(c: Ctx, col: [string, string, string], glyphs: string[]) {
  const circle = (r: number, w: number) => { c.lineWidth = w * S; c.beginPath(); c.arc(0, 0, r * S, 0, TAU); c.stroke() }
  const at = (r: number, a: number): [number, number] => [Math.sin(a) * r * S, -Math.cos(a) * r * S]
  const path = (pts: [number, number][], close = true) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath() }
  c.lineJoin = 'round'; c.lineCap = 'round'

  c.strokeStyle = c.fillStyle = col[0]
  circle(9.02, 0.09); circle(9.58, 0.09); circle(14.0, 0.1); circle(14.3, 0.05)
  // 八角星：隔两点相连，一笔画完
  c.lineWidth = 0.085 * S
  path(Array.from({ length: 8 }, (_, i) => at(8.9, (i * 3 * TAU) / 8 + TAU / 16))); c.stroke()
  circle(3.4, 0.06); circle(4.5, 0.09)
  for (let i = 0; i < 48; i++) { // 阵眼外的刻度
    const a = (i / 48) * TAU, [x0, y0] = at(4.62, a), [x1, y1] = at(i % 6 === 0 ? 5.15 : 4.86, a)
    c.lineWidth = 0.05 * S; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke()
  }
  // 外圈算筹：三种长短交替
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU, [x0, y0] = at(14.48, a), [x1, y1] = at(14.48 + [0.62, 0.3, 0.3, 0.46][i % 4], a)
    c.lineWidth = 0.07 * S; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke()
  }
  // 锁链：八条，从镇符之间拉向阵眼
  for (let i = 0; i < 8; i++) {
    c.save(); c.rotate(((i + 0.5) / 8) * TAU)
    for (let k = 0; k < 9; k++) {
      c.lineWidth = 0.075 * S; c.beginPath()
      c.ellipse(0, -(9.95 + k * 0.46) * S, (k % 2 ? 0.07 : 0.17) * S, 0.3 * S, 0, 0, TAU); c.stroke()
    }
    c.restore()
  }

  c.strokeStyle = c.fillStyle = col[1]
  // 八道镇符：上尖下平的符牌，中间一个字
  c.textAlign = 'center'; c.textBaseline = 'middle'
  c.font = `400 ${2.15 * S}px "Ma Shan Zheng", "KaiTi", serif`
  for (let i = 0; i < 8; i++) {
    c.save(); c.rotate((i / 8) * TAU); c.translate(0, -11.8 * S)
    c.lineWidth = 0.075 * S
    path([[0, -1.95], [1.25, -1.3], [1.42, 1.45], [0.5, 1.45], [0, 1.85], [-0.5, 1.45], [-1.42, 1.45], [-1.25, -1.3]].map(([x, y]) => [x * S, y * S] as [number, number])); c.stroke()
    c.fillText(glyphs[i % glyphs.length], 0, 0.12 * S)
    c.restore()
  }
  // 星点：八角星的交点外侧各一颗，连成北斗一样的折线
  for (let i = 0; i < 16; i++) { const [x, y] = at(i % 2 ? 7.9 : 6.35, (i / 16) * TAU); c.beginPath(); c.arc(x, y, (i % 2 ? 0.1 : 0.16) * S, 0, TAU); c.fill() }

  c.strokeStyle = c.fillStyle = col[2]
  // 阵眼：三道互相追逐的灵涡
  for (let i = 0; i < 3; i++) {
    c.save(); c.rotate((i / 3) * TAU)
    c.beginPath(); c.arc(0, -1.35 * S, 0.62 * S, 0, TAU); c.fill()
    c.lineWidth = 0.3 * S; c.beginPath(); c.arc(0, 0, 1.85 * S, -Math.PI / 2, -Math.PI / 2 + 1.25); c.stroke()
    c.lineWidth = 0.14 * S; c.beginPath(); c.arc(0, 0, 1.9 * S, -Math.PI / 2 + 1.2, -Math.PI / 2 + 1.75); c.stroke()
    c.restore()
  }
  circle(2.6, 0.06)
}
/** 裂痕：从阵外斜穿到阵眼旁边 */
function rift(c: Ctx, style: string, width: number) {
  const rnd = mulberry32(77)
  c.strokeStyle = style; c.lineJoin = 'miter'; c.lineCap = 'butt'
  for (const [a0, r0, r1] of [[0.72, 15.4, 2.9], [0.98, 10.4, 6.2], [3.75, 15.4, 9.8]]) {
    let a = a0
    c.lineWidth = width * S; c.beginPath()
    for (let r = r0; r >= r1; r -= 0.42) { a += (rnd() - 0.5) * 0.75 / r; c.lineTo(Math.sin(a) * r * S, -Math.cos(a) * r * S) }
    c.stroke()
  }
}

// ───────── 引雷阵（藏锋坊） ─────────
// 八卦在外、八道雷纹向内收，中间一面写着「雷」的雷鼓。半径和镇魔阵相同。
function thunderLines(c: Ctx, col: [string, string, string], glyphs: string[]) {
  const circle = (r: number, w: number) => { c.lineWidth = w * S; c.beginPath(); c.arc(0, 0, r * S, 0, TAU); c.stroke() }
  c.lineJoin = 'miter'; c.lineCap = 'butt'
  c.strokeStyle = c.fillStyle = col[0]
  circle(14.6, 0.05); circle(14.2, 0.12); circle(10.1, 0.08); circle(9.75, 0.04); circle(4.6, 0.1)
  // 八卦，乾在上，顺时针：每一爻 1 = 阳，0 = 阴，从里往外
  const GUA = [[1, 1, 1], [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 0]]
  GUA.forEach((yao, i) => {
    c.save(); c.rotate((i / 8) * TAU)
    yao.forEach((solid, k) => {
      const y = -(10.95 + k * 0.95) * S, h = 0.5 * S
      if (solid) c.fillRect(-1.7 * S, y - h / 2, 3.4 * S, h)
      else { c.fillRect(-1.7 * S, y - h / 2, 1.42 * S, h); c.fillRect(0.28 * S, y - h / 2, 1.42 * S, h) }
    })
    c.restore()
  })
  // 八道闪电，从卦间劈向雷鼓
  c.strokeStyle = c.fillStyle = col[1]
  for (let i = 0; i < 8; i++) {
    c.save(); c.rotate(((i + 0.5) / 8) * TAU)
    c.beginPath();
    [[-0.45, -13.6], [0.75, -13.6], [0.25, -10.9], [0.85, -10.9], [0.12, -8.3], [0.6, -8.3], [-0.2, -5.0], [-0.02, -7.6], [-0.5, -7.6], [-0.12, -10.1], [-0.72, -10.1]].forEach(([x, y], k) => (k ? c.lineTo(x * S, y * S) : c.moveTo(x * S, y * S)))
    c.closePath(); c.lineWidth = 0.07 * S; c.stroke()
    c.globalAlpha = 0.35; c.fill(); c.globalAlpha = 1
    c.restore()
  }
  // 雷纹：方折的回旋，绕雷鼓一圈
  c.lineWidth = 0.085 * S
  for (let i = 0; i < 16; i++) {
    c.save(); c.rotate((i / 16) * TAU); c.translate(0, -5.65 * S)
    c.beginPath();
    [[-0.85, 0.6], [-0.85, -0.6], [0.7, -0.6], [0.7, 0.42], [-0.5, 0.42], [-0.5, -0.28], [0.36, -0.28], [0.36, 0.12], [-0.12, 0.12]].forEach(([x, y], k) => (k ? c.lineTo(x * S, y * S) : c.moveTo(x * S, y * S)))
    c.stroke(); c.restore()
  }
  c.strokeStyle = c.fillStyle = col[2]
  circle(3.9, 0.14)
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; c.beginPath(); c.arc(Math.sin(a) * 4.25 * S, Math.cos(a) * 4.25 * S, 0.11 * S, 0, TAU); c.fill() } // 鼓钉
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `400 ${5.4 * S}px "Ma Shan Zheng", "KaiTi", serif`
  c.fillText(glyphs[0], 0, 0.2 * S)
}

// ───────── 周天星图（天枢台） ─────────
// 二十八宿绕一圈，四组北斗按四季斗柄指向四方，灵炉在正中。半径 22 米，单位换成 S3。
const R3 = 22, S3 = PX / (R3 * 2)
function starLines(c: Ctx, col: [string, string, string], glyphs: string[]) {
  const rnd = mulberry32(28), n = glyphs.length
  const circle = (r: number, w: number) => { c.lineWidth = w * S3; c.beginPath(); c.arc(0, 0, r * S3, 0, TAU); c.stroke() }
  const at = (r: number, a: number): [number, number] => [Math.sin(a) * r * S3, -Math.cos(a) * r * S3]
  const star = ([x, y]: [number, number], r: number) => { // 四角星
    c.beginPath()
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, q = (k % 2 ? 0.34 : 1) * r * S3; c.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q) }
    c.closePath(); c.fill()
  }
  c.lineJoin = c.lineCap = 'round'
  c.strokeStyle = c.fillStyle = col[0]
  circle(21.5, 0.13); circle(21.0, 0.06); circle(18.2, 0.06); circle(14.2, 0.13); circle(13.8, 0.05); circle(5.6, 0.12); circle(5.2, 0.05)
  for (let i = 0; i < 112; i++) { // 周天刻度
    const a = (i / 112) * TAU, [x0, y0] = at(21.0, a), [x1, y1] = at(i % 4 ? 20.75 : 20.4, a)
    c.lineWidth = 0.06 * S3; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke()
  }
  c.strokeStyle = c.fillStyle = col[1]
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `400 ${1.75 * S3}px "Ma Shan Zheng", "KaiTi", serif`
  for (let i = 0; i < n; i++) {
    c.save(); c.rotate(((i + 0.5) / n) * TAU); c.fillText(glyphs[i], 0, -19.35 * S3); c.restore()
    const [x0, y0] = at(14.2, (i / n) * TAU), [x1, y1] = at(18.2, (i / n) * TAU)
    c.lineWidth = 0.05 * S3; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke()
    // 每宿几颗星连成一串（示意，不是真实星位）
    const pts = Array.from({ length: 3 + Math.floor(rnd() * 3) }, (_, k) => at(14.9 + k * 0.7 + rnd() * 0.4, ((i + 0.25 + rnd() * 0.5) / n) * TAU))
    c.lineWidth = 0.05 * S3; c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke()
    pts.forEach((p) => star(p, 0.2))
  }
  c.strokeStyle = c.fillStyle = col[2]
  // 北斗：斗口四星加斗柄三星
  const DIPPER = [[-2.4, -7.2], [-2.7, -9.0], [-0.7, -9.5], [-0.35, -7.7], [1.2, -8.4], [2.5, -9.6], [4.2, -10.6]]
  for (let q = 0; q < 4; q++) {
    c.save(); c.rotate((q / 4) * TAU)
    c.lineWidth = 0.09 * S3; c.beginPath()
    DIPPER.forEach(([x, y], k) => (k ? c.lineTo(x * S3, y * S3) : c.moveTo(x * S3, y * S3)))
    c.moveTo(DIPPER[0][0] * S3, DIPPER[0][1] * S3); c.lineTo(DIPPER[3][0] * S3, DIPPER[3][1] * S3); c.stroke()
    DIPPER.forEach(([x, y], k) => star([x * S3, y * S3], k === 1 ? 0.62 : 0.4))
    c.restore()
  }
}

interface Design { lines: (c: Ctx, col: [string, string, string], glyphs: string[]) => void; r: number; seed: number; rift: boolean
  /** 石板分圈：[内径, 外径, 块数, 提亮] */
  rings: [number, number, number, number][] }
const DESIGNS: [Design, Design, Design] = [
  { lines: formationLines, r: R, seed: 5, rift: true, rings: [[0, 2.6, 1, 3], [2.6, 4.5, 12, 1], [4.5, 6.8, 18, 0], [6.8, 9, 24, 1], [9, 9.6, 48, 7], [9.6, 11.8, 32, 0], [11.8, 14, 36, 1], [14, 15.4, 44, 5]] },
  { lines: thunderLines, r: R, seed: 6, rift: false, rings: [[0, 4.6, 1, 4], [4.6, 6.8, 16, 0], [6.8, 9.75, 24, 1], [9.75, 10.1, 48, 7], [10.1, 14.2, 32, 1], [14.2, 15.4, 48, 5]] },
  { lines: starLines, r: R3, seed: 7, rift: false, rings: [[0, 5.2, 1, 2], [5.2, 5.6, 32, 8], [5.6, 9.8, 24, 0], [9.8, 13.8, 36, 1], [13.8, 14.2, 56, 8], [14.2, 18.2, 56, 0], [18.2, 21, 56, 2], [21, 22, 84, 7]] },
]

function formationTex(D: Design, glyphs: string[]) {
  const R = D.r, S = PX / (R * 2)
  const stone = canvasTex(PX, PX, (c) => {
    const rnd = mulberry32(D.seed)
    c.translate(PX / 2, PX / 2)
    c.fillStyle = '#1b2427'; c.beginPath(); c.arc(0, 0, R * S, 0, TAU); c.fill()
    // 扇形石板，一圈一圈铺
    D.rings.forEach(([r0, r1, n, lift], k) => {
      for (let i = 0; i < n; i++) {
        const gap = n > 1 ? 0.035 / ((r0 + r1) / 2) : 0, a0 = ((i + (k % 2) / 2) / n) * TAU + gap, a1 = ((i + 1 + (k % 2) / 2) / n) * TAU - gap
        c.fillStyle = slate(rnd, lift); c.beginPath()
        c.arc(0, 0, (r1 - 0.035) * S, a0, a1); c.arc(0, 0, Math.max(0, r0 + 0.035) * S, a1, a0, true); c.closePath(); c.fill()
        c.strokeStyle = 'rgba(190,215,215,.12)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, (r1 - 0.06) * S, a0, a1); c.stroke()
      }
    })
    // 刻痕：先描一道浅边，再压深槽
    c.save(); c.translate(2, 2); D.lines(c, ['rgba(170,200,198,.22)', 'rgba(170,200,198,.22)', 'rgba(170,200,198,.16)'], glyphs); c.restore()
    D.lines(c, ['rgba(8,18,20,.78)', 'rgba(8,18,20,.7)', 'rgba(8,18,20,.6)'], glyphs)
    if (D.rift) rift(c, 'rgba(6,10,12,.9)', 0.13)
    c.setTransform(1, 0, 0, 1, 0, 0)
    grain(c, PX, PX, rnd, 11)
    // 边缘淡出，和外面的石板接上
    c.globalCompositeOperation = 'destination-in'
    const g = c.createRadialGradient(PX / 2, PX / 2, (R - 0.12) * S, PX / 2, PX / 2, (R - 0.02) * S)
    g.addColorStop(0, '#000'); g.addColorStop(1, 'transparent')
    c.fillStyle = g; c.fillRect(0, 0, PX, PX)
  })
  const mask = canvasTex(PX, PX, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, PX, PX)
    c.translate(PX / 2, PX / 2)
    c.globalCompositeOperation = 'lighter'
    // 一层宽而淡的光晕，一层实线
    c.filter = `blur(${0.16 * S}px)`; D.lines(c, ['rgb(120,0,0)', 'rgb(0,120,0)', 'rgb(0,0,120)'], glyphs); c.filter = 'none'
    D.lines(c, ['rgb(225,0,0)', 'rgb(0,225,0)', 'rgb(0,0,200)'], glyphs)
    c.globalCompositeOperation = 'source-over'
    if (D.rift) rift(c, '#000', 0.34)
  }, false)
  return { stone, mask }
}

/** 64 × 64 的随机格点，着色器里插值成大尺度噪声，比逐像素算哈希省 */
function noiseTex() {
  const rnd = mulberry32(41), N = 64
  const t = new THREE.DataTexture(Uint8Array.from({ length: N * N }, () => rnd() * 256), N, N, THREE.RedFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}
/** 按世界坐标铺贴图，并用大尺度噪声打散重复感。below = 压在下面的层数，深度往后推一点，避免和上层闪烁 */
/** wet = 积水：低处的石板变暗、变光滑，斜看时映出天色 */
function makePaving(map: THREE.Texture, noise: THREE.Texture, meters: number, tint: string, below: number, wet: V3 | null = null) {
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  const m = new THREE.MeshStandardMaterial({ map, color: tint, roughness: 0.95, metalness: 0, polygonOffset: below > 0, polygonOffsetUnits: below * 2 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: noise }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vGround = (modelMatrix * vec4(position, 1.0)).xz;
        vMapUv = vGround / ${meters.toFixed(1)};`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround; uniform sampler2D uNoise;
        float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(uNoise, (i + f + 0.5) / 64.0).r; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float big = gn(vGround * 0.11) * 0.6 + gn(vGround * 0.31 + 7.0) * 0.4;
        diffuseColor.rgb *= 0.74 + 0.5 * big;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 1.0, 0.84), smoothstep(0.58, 0.85, gn(vGround * 0.19 + 31.0)) * 0.5);
        ${wet ? 'float pud = smoothstep(0.50, 0.62, gn(vGround * 0.17 + 3.0) * 0.6 + gn(vGround * 0.43 + 11.0) * 0.4); diffuseColor.rgb *= mix(0.92, 0.5, pud);' : ''}`)
    if (wet) sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.78, 0.2, pud);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float fz = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += ${v3(wet)} * pud * (0.16 + 0.55 * fz * fz * fz); }`)
  }
  m.customProgramCacheKey = () => 'paving' + meters + (wet ?? '')
  return m
}

/** 阵图：石面 + 自发光遮罩，一次绘制。最亮处约 0.3，低于辉光阈值，也远低于红圈（2.6） */
function makeFormation(D: Design, look: Look, glyphs: string[]) {
  const { stone, mask } = formationTex(D, glyphs)
  const pulse = { value: new THREE.Vector3() }
  const m = new THREE.MeshStandardMaterial({ map: stone, color: look.sigil.tint, emissive: '#ffffff', emissiveMap: mask, roughness: 0.92, metalness: 0, transparent: true, depthWrite: false })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPulse = pulse
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPulse;')
      .replace('#include <emissivemap_fragment>', `
        float lit = dot(texture2D(emissiveMap, vEmissiveMapUv).rgb, uPulse);
        totalEmissiveRadiance = ${v3(look.sigil.glow)} * lit;`)
  }
  m.customProgramCacheKey = () => 'formation' + look.sigil.glow
  return { m, pulse }
}

/** 阵图上的字要等书法字体，否则会用系统字体画死在贴图里 */
const fonts = new Map<string, Promise<unknown>>()
const fontFor = (text: string) => fonts.get(text) ?? fonts.set(text, document.fonts.load('400 48px "Ma Shan Zheng"', text).catch(() => [])).get(text)!

function Sigil({ look, level }: { look: Look; level: number }) {
  const text = THEME.levels[level].sigil ?? ''
  use(fontFor(text))
  const { form, disc } = useMemo(() => ({
    form: makeFormation(DESIGNS[level], look, [...text]),
    disc: new THREE.CircleGeometry(DESIGNS[level].r, 96).rotateX(-Math.PI / 2),
  }), [look, level, text])
  // 两张 2048 的贴图，换关时要还给显卡
  useEffect(() => () => { form.m.map?.dispose(); form.m.emissiveMap?.dispose(); form.m.dispose(); disc.dispose() }, [form, disc])
  useFrame(() => {
    // 约 6 秒一次呼吸；符文和阵眼依次错后，像一口气从中央传到外圈
    const t = shared.time.value * 1.05, b = (d: number) => 0.5 + 0.5 * Math.sin(t - d)
    form.pulse.value.set(0.13 + 0.17 * b(0.5), 0.14 + 0.22 * b(1.1), 0.14 + 0.2 * b(0))
  })
  return <mesh geometry={disc} material={form.m} position-y={0.016} renderOrder={-2} />
}

/** 天枢台的四条灵脉：从灵炉流向四口镇魂钟。亮度和阵图一个量级，不会盖过冲击环和红圈 */
function Veins({ look }: { look: Look }) {
  const { geo, mat } = useMemo(() => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = []
    for (const [x, z] of PYLONS) {
      const L = Math.hypot(x, z), dx = x / L, dz = z / L, w = 0.75, a = 22, b = L - 2.3, s = pos.length / 3 // 从星图边缘接到钟楼
      for (const [t, k] of [[a, -1], [a, 1], [b, -1], [b, 1]]) { pos.push(dx * t - dz * w * k, 0.017, dz * t + dx * w * k); uv.push(k, t) }
      idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.setIndex(idx)
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: shared.time },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vU; uniform float uTime;
        void main(){
          float x = abs(vU.x), edge = smoothstep(0.72, 0.8, x) * (1.0 - smoothstep(0.9, 1.0, x));
          float flow = fract(vU.y * 0.16 - uTime * 0.35), run = smoothstep(0.0, 0.7, flow) * (1.0 - smoothstep(0.85, 1.0, flow));
          float core = exp(-x * x * 14.0) * (0.12 + 0.5 * run);
          vec3 col = ${v3(look.sigil.glow)} * (edge * 0.3 + core * 0.7);
          gl_FragColor = vec4(col + vec3(0.02, 0.018, 0.022), max(0.55 * step(x, 0.95), edge));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    return { geo, mat }
  }, [look])
  return <mesh geometry={geo} material={mat} renderOrder={-2} />
}

/** 场地以外还能看见多宽的台面 */
const APRON = 3.5
/** 悬空的石台：可走区往外 3.5 米，加上山门后面放石阶和大殿的平台 */
function terraces(A: ArenaDef): Rect[] {
  return [
    ...A.regions.map(({ r: [x0, x1, z0, z1] }): Rect => [x0 - APRON, x1 + APRON, z0 - APRON, z1 + APRON]),
    ...A.gates.map((g): Rect => {
      const w = 18, far = 43
      return g.dz ? [-w, w, Math.min(g.z, g.z - g.dz * far), Math.max(g.z, g.z - g.dz * far)] : [Math.min(g.x, g.x - g.dx * far), Math.max(g.x, g.x - g.dx * far), -w, w]
    }),
  ]
}
/** 石台的崖壁：越往下越没进云里 */
function Cliffs({ rects, look }: { rects: Rect[]; look: Look }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: shared.time },
    vertexShader: 'varying vec3 vP; varying vec3 vN; void main(){ vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }',
    fragmentShader: `varying vec3 vP; varying vec3 vN; uniform float uTime; ${cloudGlsl(look)}
      void main(){
        float u = abs(vN.x) > 0.5 ? vP.z : vP.x;
        float k = bn(vec2(u * 0.55, vP.y * 0.3)) * 0.6 + bn(vec2(u * 1.3, vP.y * 1.1)) * 0.4;
        vec3 rock = vec3(0.085, 0.068, 0.098) * (0.55 + 0.9 * k) * (vN.x + vN.z > 0.5 ? 1.0 : 0.7);
        rock = mix(rock, vec3(0.20, 0.165, 0.19), smoothstep(-0.9, -0.7, vP.y)); // 顶上一道条石
        rock *= 1.0 - 0.6 * smoothstep(-0.75, -0.85, vP.y) * smoothstep(-1.5, -0.85, vP.y);
        // 云雾往上漫，边缘高低不平
        float up = bf(vec2(u * 0.16 + uTime * 0.05, vP.y * 0.12 - uTime * 0.03)) * 7.0;
        gl_FragColor = vec4(mix(rock, cloudCol(vP.xz, uTime), smoothstep(-2.0, -9.0, vP.y - up + 3.5)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), [look])
  return <>{rects.map(([x0, x1, z0, z1], i) => (
    // 顶面留给地面贴图，盒子往下让 6 厘米，避免闪烁
    <mesh key={i} material={mat} position={[(x0 + x1) / 2, (CLOUD_Y - 3 - 0.06) / 2, (z0 + z1) / 2]} renderOrder={3}><boxGeometry args={[x1 - x0, -CLOUD_Y + 3 - 0.06, z1 - z0]} /></mesh>
  ))}</>
}

export function Ground({ A, look, level }: { A: ArenaDef; look: Look; level: number }) {
  const { base, road, plaza } = useMemo(() => {
    const noise = noiseTex(), flat = slabs(1024, 256, 128, 11, 0), long = slabs(1024, 128, 256, 23, -2)
    const { ground: G } = look, wet = G.wet > 0 ? look.sky.haze : null
    return {
      base: makePaving(long, noise, 6, G.base, 2),
      road: makePaving(long, noise, 8, G.road, 1, wet),
      plaza: makePaving(flat, noise, 8, G.plaza, 0, wet),
    }
  }, [look])
  useEffect(() => () => { for (const m of [base, road, plaza]) { m.map?.dispose(); m.dispose() } }, [base, road, plaza])
  const roads = A.regions.filter((g) => g.kind === 'road'), plazas = A.regions.filter((g) => g.kind === 'plaza')
  const floating = look.outside === 'clouds'
  const outer = useMemo((): Rect[] => (floating ? terraces(A) : [[-200, 200, -200, 200]]), [A, floating])
  // 三层都不透明，按广场、山道、外围的次序画，还要排在角色和建筑后面：被盖住的像素不再着色。
  // 纵横两组会相交，纵向的压低一点，避免闪烁
  const layer = (rs: Rect[], y: number, m: THREE.Material, o: number) => rs.map(([x0, x1, z0, z1], i) => (
    <mesh key={o + '-' + i} rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, y - (z1 - z0 > x1 - x0 ? 0.003 : 0), (z0 + z1) / 2]} material={m} renderOrder={o}><planeGeometry args={[x1 - x0, z1 - z0]} /></mesh>
  ))
  return (
    <group>
      {layer(outer, 0, base, 3)}
      {layer(roads.map((g) => g.r), 0.006, road, 2)}
      {layer(plazas.map((g) => g.r), 0.012, plaza, 1)}
      {floating && <><Cliffs rects={outer} look={look} /><Veins look={look} /></>}
      <Suspense fallback={null}><Sigil look={look} level={level} /></Suspense>
    </group>
  )
}
