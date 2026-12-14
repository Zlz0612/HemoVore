// 写实版的程序化贴图：
// 1) 地面遮罩：按关卡布局烘焙到一张画布上（R 墙角与障碍物周围的污垢、G 积水、B 修补块），地面着色器按世界坐标采样
// 2) 地面贴花图集：井盖、雨水箅、标线、箭头、字、油渍、裂缝、焦痕……颜色 + 由高度图推出的法线
// 3) 道具贴图：沙袋麻布、警示条纹、军用木箱、集装箱瓦楞、净化塔金属面板
import * as THREE from 'three'
import type { ArenaDef } from '../game/arena'
import { mulberry32, type Layout } from './layout'

/** 遮罩覆盖的世界范围：[-MASK_E, MASK_E]² */
export const MASK_E = 100
const MN = 1024

function canvas(w: number, h = w) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return c
}
const W2P = (v: number) => ((v + MASK_E) / (2 * MASK_E)) * MN
const M2P = (m: number) => (m / (2 * MASK_E)) * MN

/** 缩小再放大一次，得到廉价的大半径模糊（不依赖 ctx.filter，Safari 也能用） */
function blurred(src: HTMLCanvasElement, small: number) {
  const s = canvas(small)
  const sc = s.getContext('2d')!
  sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = 'high'
  sc.drawImage(src, 0, 0, small, small)
  const out = canvas(src.width)
  const oc = out.getContext('2d')!
  oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = 'high'
  oc.drawImage(s, 0, 0, src.width, src.height)
  return out
}

function blob(c: CanvasRenderingContext2D, x: number, z: number, r: number, a: number, rnd: () => number, lumps = 6) {
  for (let k = 0; k < lumps; k++) {
    const px = W2P(x + (rnd() - 0.5) * r * 1.2), pz = W2P(z + (rnd() - 0.5) * r * 1.2)
    const pr = M2P(r * (0.35 + rnd() * 0.55))
    const g = c.createRadialGradient(px, pz, 0, px, pz, pr)
    g.addColorStop(0, `rgba(255,255,255,${a})`)
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.75})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = g
    c.beginPath(); c.arc(px, pz, pr, 0, 7); c.fill()
  }
}

export function buildGroundMask(A: ArenaDef, L: Layout) {
  const rnd = mulberry32(A.seed * 7 + 3)
  const walkPts = () => {
    for (let t = 0; t < 50; t++) {
      const x = (rnd() - 0.5) * 2 * 72, z = (rnd() - 0.5) * 2 * 72
      if (isWalkableIn(A, x, z)) return [x, z] as const
    }
    return [0, 0] as const
  }

  // ── R：污垢 ──
  const solid = canvas(MN)
  const sc = solid.getContext('2d')!
  sc.fillStyle = '#fff'; sc.fillRect(0, 0, MN, MN)
  sc.fillStyle = '#000'
  for (const g of A.regions) {
    const [x0, x1, z0, z1] = g.r
    sc.fillRect(W2P(x0), W2P(z0), M2P(x1 - x0), M2P(z1 - z0))
  }
  // 障碍物也算“墙脚”，周围积灰
  sc.fillStyle = '#fff'
  for (const o of A.obstacles) sc.fillRect(W2P(o.x - o.hw), W2P(o.z - o.hd), M2P(o.hw * 2), M2P(o.hd * 2))
  const near = blurred(solid, 160), far = blurred(solid, 48)
  const grime = canvas(MN)
  const gc = grime.getContext('2d')!
  gc.globalAlpha = 0.85; gc.drawImage(near, 0, 0)
  gc.globalAlpha = 0.45; gc.globalCompositeOperation = 'lighter'; gc.drawImage(far, 0, 0)
  gc.globalCompositeOperation = 'source-over'; gc.globalAlpha = 1
  // 车道轮迹：每条车道两道深色带
  for (const g of A.regions) {
    if (g.kind !== 'road') continue
    const [x0, x1, z0, z1] = g.r
    const alongX = x1 - x0 > z1 - z0
    const c0 = alongX ? z0 : x0, c1 = alongX ? z1 : x1
    const w = c1 - c0
    for (const lane of [0.22, 0.4, 0.6, 0.78]) for (const wheel of [-0.85, 0.85]) {
      const c = c0 + w * lane + wheel
      gc.fillStyle = 'rgba(255,255,255,0.13)'
      if (alongX) gc.fillRect(W2P(x0), W2P(c - 0.35), M2P(x1 - x0), M2P(0.7))
      else gc.fillRect(W2P(c - 0.35), W2P(z0), M2P(0.7), M2P(z1 - z0))
    }
  }
  // 零散污渍
  for (let i = 0; i < 70; i++) { const [x, z] = walkPts(); blob(gc, x, z, 1.5 + rnd() * 5, 0.12 + rnd() * 0.18, rnd) }
  // 车底油污
  for (const o of A.obstacles) if (['car', 'police', 'van', 'truck'].includes(o.kind)) blob(gc, o.x, o.z, Math.max(o.hw, o.hd) * 1.3, 0.35, rnd, 8)

  // ── G：积水 ──
  const wet = canvas(MN)
  const wc = wet.getContext('2d')!
  const puddles = A.theme.weather === 'rain' ? 46 : A.theme.weather === 'ash' ? 10 : 24
  for (let i = 0; i < puddles; i++) {
    let [x, z] = walkPts()
    // 一半的水坑贴着路缘（排水坡）
    if (rnd() < 0.5 && L.curbs.length) {
      const c = L.curbs[Math.floor(rnd() * L.curbs.length)]
      x = c.x + (c.w > c.d ? (rnd() - 0.5) * c.w : 0)
      z = c.z + (c.w > c.d ? 0 : (rnd() - 0.5) * c.d)
    }
    blob(wc, x, z, 1.2 + rnd() * 3.2, 0.55, rnd, 7)
  }

  // ── B：路面修补块（深色新沥青 / 换过的石板） ──
  const patch = canvas(MN)
  const pc = patch.getContext('2d')!
  pc.fillStyle = '#fff'
  for (let i = 0; i < 26; i++) {
    const [x, z] = walkPts()
    const w = 1.2 + rnd() * 4, d = 0.8 + rnd() * 2.5
    pc.save(); pc.translate(W2P(x), W2P(z)); pc.rotate(rnd() < 0.7 ? 0 : Math.PI / 2)
    pc.fillRect(-M2P(w) / 2, -M2P(d) / 2, M2P(w), M2P(d))
    pc.restore()
  }
  // 沿路边的长条修补（埋管道）
  for (let i = 0; i < 5; i++) {
    const g = A.regions[Math.floor(rnd() * A.regions.length)]
    const [x0, x1, z0, z1] = g.r
    const alongX = x1 - x0 > z1 - z0
    const len = 8 + rnd() * 18
    if (alongX) pc.fillRect(W2P(x0 + rnd() * (x1 - x0 - len)), W2P(z0 + 1.5 + rnd() * (z1 - z0 - 3)), M2P(len), M2P(0.7))
    else pc.fillRect(W2P(x0 + 1.5 + rnd() * (x1 - x0 - 3)), W2P(z0 + rnd() * (z1 - z0 - len)), M2P(0.7), M2P(len))
  }

  const out = canvas(MN)
  const oc = out.getContext('2d')!
  const img = oc.createImageData(MN, MN)
  const R = gc.getImageData(0, 0, MN, MN).data, G = wc.getImageData(0, 0, MN, MN).data, B = pc.getImageData(0, 0, MN, MN).data
  // 画布用的是预乘 alpha 的白色，读取时用 alpha 通道当灰度
  const lum = (d: Uint8ClampedArray, i: number) => (d[i] * d[i + 3]) / 255
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = lum(R, i); img.data[i + 1] = lum(G, i); img.data[i + 2] = lum(B, i); img.data[i + 3] = 255
  }
  oc.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(out)
  t.colorSpace = THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.anisotropy = 4
  return t
}

function isWalkableIn(A: ArenaDef, x: number, z: number) {
  for (const g of A.regions) { const [x0, x1, z0, z1] = g.r; if (x > x0 + 1 && x < x1 - 1 && z > z0 + 1 && z < z1 - 1) return !A.obstacles.some((o) => Math.abs(x - o.x) < o.hw + 1 && Math.abs(z - o.z) < o.hd + 1) }
  return false
}

// ───────── 高度图 → 法线贴图 ─────────
function heightToNormal(h: HTMLCanvasElement, strength: number, wrap = true) {
  const W = h.width, H = h.height
  const src = h.getContext('2d')!.getImageData(0, 0, W, H).data
  const out = canvas(W, H)
  const oc = out.getContext('2d')!
  const img = oc.createImageData(W, H)
  const at = (x: number, y: number) => {
    if (wrap) { x = (x + W) % W; y = (y + H) % H } else { x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y)) }
    return src[(y * W + x) * 4] / 255
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength
    // 画布 y 向下，OpenGL 法线贴图 v 向上：dy 取反
    const nx = -dx, ny = dy, nz = 1
    const l = Math.hypot(nx, ny, nz)
    const i = (y * W + x) * 4
    img.data[i] = (nx / l * 0.5 + 0.5) * 255
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255
    img.data[i + 3] = 255
  }
  oc.putImageData(img, 0, 0)
  return out
}

function texFrom(c: HTMLCanvasElement, srgb: boolean, repeat?: [number, number]) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]) }
  return t
}

/** 细碎噪点（颗粒感） */
function speckle(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, n: number, rnd: () => number, cols: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = cols[Math.floor(rnd() * cols.length)]
    c.fillRect(x + rnd() * w, y + rnd() * h, size * (0.5 + rnd()), size * (0.5 + rnd()))
  }
}

/** 磨损：用随机透明斑点擦掉一部分（标线、油漆） */
function wear(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, amt: number, rnd: () => number) {
  c.save()
  c.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < amt; i++) {
    const r = 1 + rnd() * rnd() * 7
    c.globalAlpha = 0.3 + rnd() * 0.7
    c.beginPath(); c.arc(x + rnd() * w, y + rnd() * h, r, 0, 7); c.fill()
  }
  c.restore()
}

// ───────── 地面贴花图集（4×4 格，每格 256px） ─────────
export const DECAL = {
  manhole: 0, drain: 1, paint: 2, arrow: 3, slow: 4, stop: 5, hazard: 6, chevron: 7,
  oil: 8, skid: 9, crack: 10, scorch: 11, noEntry: 12, hatch: 13, litter: 14, vent: 15,
} as const
export type DecalKind = keyof typeof DECAL
const CELL = 256, GRID = 4

export function buildDecalAtlas() {
  const S = CELL * GRID
  const col = canvas(S), hgt = canvas(S)
  const c = col.getContext('2d')!, h = hgt.getContext('2d')!
  h.fillStyle = '#808080'; h.fillRect(0, 0, S, S)
  const rnd = mulberry32(77)
  const font = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'
  const cell = (k: number, f: (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D) => void) => {
    const x = (k % GRID) * CELL, y = Math.floor(k / GRID) * CELL
    for (const ctx of [c, h]) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, CELL, CELL); ctx.clip(); ctx.translate(x, y) }
    f(c, h)
    c.restore(); h.restore()
  }
  const hv = (v: number) => { const g = Math.round(v * 255); return `rgb(${g},${g},${g})` }

  // 井盖：铸铁圆盖，同心环 + 防滑凸点 + 字
  cell(DECAL.manhole, (c, h) => {
    const m = 128
    c.fillStyle = '#1b1a19'; c.beginPath(); c.arc(m, m, 124, 0, 7); c.fill()
    c.fillStyle = '#34302c'; c.beginPath(); c.arc(m, m, 112, 0, 7); c.fill()
    h.fillStyle = hv(0.3); h.beginPath(); h.arc(m, m, 124, 0, 7); h.fill()
    h.fillStyle = hv(0.55); h.beginPath(); h.arc(m, m, 112, 0, 7); h.fill()
    for (let r = 30; r < 106; r += 19) {
      c.strokeStyle = '#46403a'; c.lineWidth = 5; c.beginPath(); c.arc(m, m, r, 0, 7); c.stroke()
      h.strokeStyle = hv(0.75); h.lineWidth = 5; h.beginPath(); h.arc(m, m, r, 0, 7); h.stroke()
    }
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2
      c.strokeStyle = '#3e3934'; c.lineWidth = 4
      c.beginPath(); c.moveTo(m + Math.cos(ang) * 30, m + Math.sin(ang) * 30); c.lineTo(m + Math.cos(ang) * 106, m + Math.sin(ang) * 106); c.stroke()
      h.strokeStyle = hv(0.72); h.lineWidth = 4
      h.beginPath(); h.moveTo(m + Math.cos(ang) * 30, m + Math.sin(ang) * 30); h.lineTo(m + Math.cos(ang) * 106, m + Math.sin(ang) * 106); h.stroke()
    }
    c.fillStyle = '#2a2622'; c.beginPath(); c.arc(m, m, 26, 0, 7); c.fill()
    c.fillStyle = '#5a5048'; c.font = `900 22px ${font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('污水', m, m)
    h.fillStyle = hv(0.7); h.font = c.font; h.textAlign = 'center'; h.textBaseline = 'middle'; h.fillText('污水', m, m)
    // 锈迹与磨亮的凸起
    c.globalAlpha = 0.35; speckle(c, 10, 10, 236, 236, 500, rnd, ['#6a3c1c', '#4a2a14', '#77706a'], 3); c.globalAlpha = 1
    c.globalCompositeOperation = 'destination-in'; c.beginPath(); c.arc(m, m, 124, 0, 7); c.fill(); c.globalCompositeOperation = 'source-over'
  })
  // 雨水箅：长方形，横向格栅
  cell(DECAL.drain, (c, h) => {
    c.fillStyle = '#262422'; c.fillRect(8, 60, 240, 136)
    h.fillStyle = hv(0.6); h.fillRect(8, 60, 240, 136)
    for (let x = 24; x < 236; x += 18) {
      c.fillStyle = '#020202'; c.fillRect(x, 74, 10, 108)
      h.fillStyle = hv(0.05); h.fillRect(x, 74, 10, 108)
    }
    c.globalAlpha = 0.4; speckle(c, 8, 60, 240, 136, 300, rnd, ['#5a3418', '#45403a'], 3); c.globalAlpha = 1
  })
  // 纯色标线（白色，实例颜色染色），带磨损
  cell(DECAL.paint, (c) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, 256, 256)
    wear(c, 0, 0, 256, 256, 260, rnd)
  })
  // 直行箭头
  cell(DECAL.arrow, (c) => {
    c.fillStyle = '#fff'
    c.beginPath(); c.moveTo(128, 10); c.lineTo(200, 100); c.lineTo(150, 100); c.lineTo(150, 246); c.lineTo(106, 246); c.lineTo(106, 100); c.lineTo(56, 100); c.closePath(); c.fill()
    wear(c, 0, 0, 256, 256, 160, rnd)
  })
  const text = (k: number, t: string, size: number) => cell(k, (c) => {
    c.fillStyle = '#fff'; c.font = `900 ${size}px ${font}`; c.textAlign = 'center'; c.textBaseline = 'middle'
    c.save(); c.translate(128, 128); c.scale(1, 1.6); c.fillText(t, 0, 4); c.restore()
    wear(c, 0, 0, 256, 256, 140, rnd)
  })
  text(DECAL.slow, '慢', 170)
  text(DECAL.stop, '停', 170)
  // 黄黑警示条纹（不染色）
  cell(DECAL.hazard, (c) => {
    c.fillStyle = '#d4a017'; c.fillRect(0, 0, 256, 256)
    c.fillStyle = '#111'
    for (let k = -256; k < 512; k += 64) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k + 32, 0); c.lineTo(k + 32 + 256, 256); c.lineTo(k + 256, 256); c.closePath(); c.fill() }
    wear(c, 0, 0, 256, 256, 220, rnd)
  })
  // 导向 V 字
  cell(DECAL.chevron, (c) => {
    c.fillStyle = '#fff'
    for (const y of [20, 110]) { c.beginPath(); c.moveTo(20, y + 100); c.lineTo(128, y); c.lineTo(236, y + 100); c.lineTo(236, y + 130); c.lineTo(128, y + 34); c.lineTo(20, y + 130); c.closePath(); c.fill() }
    wear(c, 0, 0, 256, 256, 150, rnd)
  })
  // 油渍：深色不规则 + 一点油膜虹彩
  cell(DECAL.oil, (c) => {
    for (let i = 0; i < 18; i++) {
      const x = 128 + (rnd() - 0.5) * 120, y = 128 + (rnd() - 0.5) * 120, r = 20 + rnd() * 55
      const g = c.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, 'rgba(6,5,4,0.55)'); g.addColorStop(0.7, 'rgba(10,8,6,0.35)'); g.addColorStop(1, 'rgba(10,8,6,0)')
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill()
    }
    c.globalAlpha = 0.12
    for (const cc of ['#3050a0', '#a04090', '#30a080']) { const x = 100 + rnd() * 56, y = 100 + rnd() * 56; c.fillStyle = cc; c.beginPath(); c.ellipse(x, y, 40, 22, rnd() * 3, 0, 7); c.fill() }
    c.globalAlpha = 1
  })
  // 刹车痕：两道平行的深色长条
  cell(DECAL.skid, (c) => {
    for (const x of [70, 186]) {
      const g = c.createLinearGradient(0, 0, 0, 256)
      g.addColorStop(0, 'rgba(8,8,8,0)'); g.addColorStop(0.2, 'rgba(8,8,8,0.6)'); g.addColorStop(1, 'rgba(8,8,8,0.75)')
      c.fillStyle = g
      c.beginPath(); c.moveTo(x - 14, 0); c.bezierCurveTo(x - 10, 90, x + 8, 170, x + 4, 256); c.lineTo(x + 30, 256); c.bezierCurveTo(x + 34, 170, x + 14, 90, x + 14, 0); c.fill()
    }
    wear(c, 0, 0, 256, 256, 200, rnd)
  })
  // 裂缝：分叉折线，同时压进高度图
  cell(DECAL.crack, (c, h) => {
    const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
      c.strokeStyle = `rgba(5,5,5,${0.55 + w * 0.1})`; h.strokeStyle = hv(0.15)
      c.lineWidth = h.lineWidth = w
      c.lineCap = h.lineCap = 'round'
      c.beginPath(); h.beginPath(); c.moveTo(x, y); h.moveTo(x, y)
      for (let s = 0; s < len; s += 9) {
        ang += (rnd() - 0.5) * 0.8
        x += Math.cos(ang) * 9; y += Math.sin(ang) * 9
        c.lineTo(x, y); h.lineTo(x, y)
        if (depth < 3 && rnd() < 0.08) { c.stroke(); h.stroke(); branch(x, y, ang + (rnd() < 0.5 ? 0.9 : -0.9), len * 0.5, Math.max(1, w * 0.6), depth + 1); c.beginPath(); h.beginPath(); c.moveTo(x, y); h.moveTo(x, y) }
      }
      c.stroke(); h.stroke()
    }
    branch(20, 128, 0, 230, 3.2, 0)
    branch(128, 128, 1.9, 100, 2, 1)
  })
  // 焦痕：爆炸烧黑 + 放射纹
  cell(DECAL.scorch, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 126)
    g.addColorStop(0, 'rgba(4,3,3,0.92)'); g.addColorStop(0.45, 'rgba(10,7,6,0.75)'); g.addColorStop(1, 'rgba(10,7,6,0)')
    c.fillStyle = g; c.beginPath(); c.arc(128, 128, 126, 0, 7); c.fill()
    c.strokeStyle = 'rgba(0,0,0,0.5)'
    for (let i = 0; i < 40; i++) { const a = rnd() * 7, r0 = 30 + rnd() * 30, r1 = r0 + 30 + rnd() * 60; c.lineWidth = 1 + rnd() * 3; c.beginPath(); c.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); c.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1); c.stroke() }
  })
  text(DECAL.noEntry, '禁区', 92)
  // 检修盖板：方形 + 螺栓 + 把手槽
  cell(DECAL.hatch, (c, h) => {
    c.fillStyle = '#2a2b2d'; c.fillRect(14, 14, 228, 228)
    h.fillStyle = hv(0.3); h.fillRect(10, 10, 236, 236)
    h.fillStyle = hv(0.6); h.fillRect(22, 22, 212, 212)
    c.fillStyle = '#3a3c40'; c.fillRect(22, 22, 212, 212)
    for (const [x, y] of [[36, 36], [220, 36], [36, 220], [220, 220]]) {
      c.fillStyle = '#62646a'; c.beginPath(); c.arc(x, y, 9, 0, 7); c.fill()
      h.fillStyle = hv(0.85); h.beginPath(); h.arc(x, y, 9, 0, 7); h.fill()
    }
    c.fillStyle = '#0a0a0a'; c.fillRect(98, 118, 60, 20); h.fillStyle = hv(0.1); h.fillRect(98, 118, 60, 20)
    c.globalAlpha = 0.5; speckle(c, 22, 22, 212, 212, 400, rnd, ['#55483a', '#1e1e1e', '#6a5a40'], 3); c.globalAlpha = 1
  })
  // 垃圾碎屑：纸片、烟头、落叶
  cell(DECAL.litter, (c) => {
    for (let i = 0; i < 26; i++) {
      const x = 20 + rnd() * 216, y = 20 + rnd() * 216
      c.save(); c.translate(x, y); c.rotate(rnd() * 7)
      const k = rnd()
      if (k < 0.4) { c.fillStyle = ['#b8b2a2', '#8a8678', '#c8c0aa'][i % 3]; c.fillRect(-12, -8, 18 + rnd() * 12, 12 + rnd() * 8) }
      else if (k < 0.7) { c.fillStyle = ['#5a3a1a', '#6a4a20', '#3a2a12'][i % 3]; c.beginPath(); c.ellipse(0, 0, 10, 5, 0, 0, 7); c.fill() }
      else { c.fillStyle = '#d8d0c0'; c.fillRect(-6, -1.5, 12, 3); c.fillStyle = '#a06030'; c.fillRect(4, -1.5, 3, 3) }
      c.restore()
    }
  })
  // 通风格栅（净化中枢）：方框 + 斜百叶
  cell(DECAL.vent, (c, h) => {
    c.fillStyle = '#1e2024'; c.fillRect(10, 10, 236, 236); h.fillStyle = hv(0.65); h.fillRect(10, 10, 236, 236)
    for (let y = 26; y < 232; y += 16) {
      const g = c.createLinearGradient(0, y, 0, y + 12); g.addColorStop(0, '#5a5e66'); g.addColorStop(1, '#050506')
      c.fillStyle = g; c.fillRect(24, y, 208, 12)
      const hg = h.createLinearGradient(0, y, 0, y + 12); hg.addColorStop(0, hv(0.7)); hg.addColorStop(1, hv(0.15))
      h.fillStyle = hg; h.fillRect(24, y, 208, 12)
    }
  })

  const map = texFrom(col, true)
  const normalMap = texFrom(heightToNormal(hgt, 3, false), false)
  map.generateMipmaps = normalMap.generateMipmaps = true
  return { map, normalMap }
}
export function decalRect(k: number): [number, number, number, number] {
  // 返回 uv 偏移与缩放（画布 y 向下，纹理 flipY 后 v 向上）；四周缩进半像素防止串格
  const pad = 2 / (CELL * GRID)
  const s = 1 / GRID
  const cx = k % GRID, cy = Math.floor(k / GRID)
  return [cx * s + pad, 1 - (cy + 1) * s + pad, s - pad * 2, s - pad * 2]
}

// ───────── 道具贴图 ─────────
type PropTex = { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture }
const propCache = new Map<string, PropTex>()
function cached(key: string, make: () => PropTex) {
  let t = propCache.get(key)
  if (!t) { t = make(); propCache.set(key, t) }
  return t
}

/** 沙袋：麻布编织纹 + 缝线 + 污渍 */
export function burlapTex() {
  return cached('burlap', () => {
    const N = 256, rnd = mulberry32(11)
    const c = canvas(N), h = canvas(N)
    const cc = c.getContext('2d')!, hc = h.getContext('2d')!
    cc.fillStyle = '#7b6a4a'; cc.fillRect(0, 0, N, N)
    hc.fillStyle = '#808080'; hc.fillRect(0, 0, N, N)
    for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) {
      const odd = ((x + y) / 4) % 2
      const v = 0.85 + rnd() * 0.3
      cc.fillStyle = `rgb(${Math.round(124 * v)},${Math.round(107 * v)},${Math.round(76 * v)})`
      cc.fillRect(x, y, odd ? 4 : 3, odd ? 3 : 4)
      hc.fillStyle = odd ? '#b0b0b0' : '#606060'
      hc.fillRect(x, y, odd ? 4 : 3, odd ? 3 : 4)
    }
    // 缝线
    cc.strokeStyle = '#3a3020'; hc.strokeStyle = '#303030'; cc.lineWidth = hc.lineWidth = 3
    for (const ctx of [cc, hc]) { ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(N, 18); ctx.moveTo(0, N - 18); ctx.lineTo(N, N - 18); ctx.stroke(); ctx.setLineDash([]) }
    // 泥渍
    for (let i = 0; i < 14; i++) {
      const x = rnd() * N, y = rnd() * N, r = 10 + rnd() * 40
      const g = cc.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, 'rgba(40,30,18,0.45)'); g.addColorStop(1, 'rgba(40,30,18,0)')
      cc.fillStyle = g; cc.fillRect(x - r, y - r, r * 2, r * 2)
    }
    return { map: texFrom(c, true, [1, 1]), normalMap: texFrom(heightToNormal(h, 2.5), false, [1, 1]) }
  })
}

/** 黄黑警示条纹（路障顶部） */
export function hazardTex() {
  return cached('hazard', () => {
    const N = 256, rnd = mulberry32(5)
    const c = canvas(N * 2, N / 2), h = canvas(N * 2, N / 2)
    const cc = c.getContext('2d')!, hc = h.getContext('2d')!
    cc.fillStyle = '#c99a1c'; cc.fillRect(0, 0, N * 2, N / 2)
    cc.fillStyle = '#121212'
    for (let k = -N; k < N * 2; k += 64) { cc.beginPath(); cc.moveTo(k, 0); cc.lineTo(k + 32, 0); cc.lineTo(k + 32 + N / 2, N / 2); cc.lineTo(k + N / 2, N / 2); cc.closePath(); cc.fill() }
    // 掉漆露出水泥
    cc.globalAlpha = 0.8
    for (let i = 0; i < 260; i++) { cc.fillStyle = rnd() < 0.5 ? '#77736a' : '#5a564e'; const r = 1 + rnd() * rnd() * 6; cc.beginPath(); cc.arc(rnd() * N * 2, rnd() * N / 2, r, 0, 7); cc.fill() }
    cc.globalAlpha = 1
    hc.fillStyle = '#808080'; hc.fillRect(0, 0, N * 2, N / 2)
    speckle(hc, 0, 0, N * 2, N / 2, 900, rnd, ['#6a6a6a', '#959595'], 2)
    return { map: texFrom(c, true, [1, 1]), normalMap: texFrom(heightToNormal(h, 1.5), false, [1, 1]) }
  })
}

/** 军用木箱：墨绿漆木板 + 角铁 + 喷漆编号 */
export function crateTex() {
  return cached('crate', () => {
    const N = 512, rnd = mulberry32(23)
    const c = canvas(N), h = canvas(N)
    const cc = c.getContext('2d')!, hc = h.getContext('2d')!
    hc.fillStyle = '#909090'; hc.fillRect(0, 0, N, N)
    for (let y = 0; y < N; y += 64) {
      const v = 0.85 + rnd() * 0.25
      cc.fillStyle = `rgb(${Math.round(62 * v)},${Math.round(70 * v)},${Math.round(44 * v)})`
      cc.fillRect(0, y, N, 64)
      // 木纹
      cc.globalAlpha = 0.18
      for (let k = 0; k < 18; k++) { cc.strokeStyle = rnd() < 0.5 ? '#1e2214' : '#7a8460'; cc.lineWidth = 1 + rnd() * 2; cc.beginPath(); const yy = y + rnd() * 64; cc.moveTo(0, yy); cc.bezierCurveTo(N * 0.3, yy + (rnd() - 0.5) * 10, N * 0.6, yy + (rnd() - 0.5) * 10, N, yy); cc.stroke() }
      cc.globalAlpha = 1
      cc.fillStyle = '#0e100a'; cc.fillRect(0, y, N, 3)
      hc.fillStyle = '#303030'; hc.fillRect(0, y, N, 4)
    }
    // 外框角铁
    cc.fillStyle = '#2a2c28'; hc.fillStyle = '#d0d0d0'
    for (const ctx of [cc, hc]) { ctx.fillRect(0, 0, N, 34); ctx.fillRect(0, N - 34, N, 34); ctx.fillRect(0, 0, 34, N); ctx.fillRect(N - 34, 0, 34, N) }
    cc.fillStyle = '#6a6c66'; hc.fillStyle = '#ffffff'
    for (const [x, y] of [[17, 17], [N - 17, 17], [17, N - 17], [N - 17, N - 17], [N / 2, 17], [N / 2, N - 17], [17, N / 2], [N - 17, N / 2]]) for (const ctx of [cc, hc]) { ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill() }
    // 喷漆
    cc.fillStyle = 'rgba(220,210,170,0.85)'; cc.font = '900 70px "Consolas","Courier New",monospace'; cc.textAlign = 'center'; cc.textBaseline = 'middle'
    cc.fillText('HV-07', N / 2, N / 2 - 40)
    cc.font = '900 46px "Microsoft YaHei","PingFang SC",sans-serif'; cc.fillText('危险 · 易燃', N / 2, N / 2 + 40)
    wear(cc, 60, 150, N - 120, 200, 120, rnd)
    cc.fillStyle = '#c33'; cc.globalAlpha = 0.85; cc.beginPath(); cc.moveTo(N / 2, N - 120); cc.lineTo(N / 2 + 34, N - 62); cc.lineTo(N / 2 - 34, N - 62); cc.closePath(); cc.fill(); cc.globalAlpha = 1
    // 磨损高光与灰
    cc.globalAlpha = 0.3; speckle(cc, 0, 0, N, N, 1200, rnd, ['#9a9a80', '#1a1a10', '#5a4a30'], 2); cc.globalAlpha = 1
    return { map: texFrom(c, true), normalMap: texFrom(heightToNormal(h, 3), false) }
  })
}

/** 集装箱：竖向瓦楞 + 锈迹流痕 + 喷涂字样（长边）/ 双开门与门杆（短边）。灰度为主，由材质颜色上色 */
export function containerTex(end: boolean) {
  return cached('container' + end, () => {
    const W = 512, H = 256, rnd = mulberry32(end ? 31 : 37)
    const c = canvas(W, H), h = canvas(W, H)
    const cc = c.getContext('2d')!, hc = h.getContext('2d')!
    cc.fillStyle = '#d8d8d8'; cc.fillRect(0, 0, W, H)
    const ribs = end ? 0 : 40
    for (let i = 0; i < ribs; i++) {
      const x = (i / ribs) * W, w = W / ribs
      const g = hc.createLinearGradient(x, 0, x + w, 0)
      g.addColorStop(0, '#404040'); g.addColorStop(0.3, '#d0d0d0'); g.addColorStop(0.7, '#d0d0d0'); g.addColorStop(1, '#404040')
      hc.fillStyle = g; hc.fillRect(x, 0, w, H)
      const g2 = cc.createLinearGradient(x, 0, x + w, 0)
      g2.addColorStop(0, '#b0b0b0'); g2.addColorStop(0.5, '#e4e4e4'); g2.addColorStop(1, '#a8a8a8')
      cc.fillStyle = g2; cc.fillRect(x, 0, w, H)
    }
    if (end) {
      hc.fillStyle = '#909090'; hc.fillRect(0, 0, W, H)
      for (const x0 of [8, W / 2 + 4]) {
        for (let k = 0; k < 6; k++) { const y = 20 + k * 38; cc.fillStyle = '#c4c4c4'; cc.fillRect(x0, y, W / 2 - 12, 30); hc.fillStyle = '#c0c0c0'; hc.fillRect(x0, y, W / 2 - 12, 30) }
      }
      for (const x of [W * 0.2, W * 0.32, W * 0.68, W * 0.8]) { cc.fillStyle = '#6a6a6a'; cc.fillRect(x - 5, 0, 10, H); hc.fillStyle = '#ffffff'; hc.fillRect(x - 5, 0, 10, H) }
      cc.fillStyle = '#303030'; cc.fillRect(W / 2 - 2, 0, 4, H); hc.fillStyle = '#202020'; hc.fillRect(W / 2 - 2, 0, 4, H)
    } else {
      cc.fillStyle = 'rgba(245,245,245,0.9)'; cc.font = '900 44px "Arial Black","Microsoft YaHei",sans-serif'; cc.textBaseline = 'top'
      cc.fillText('HEMO LOGISTICS', 30, 30)
      cc.font = '700 22px "Consolas",monospace'; cc.fillText('HVLU 270413 6   22G1', 34, 84)
      wear(cc, 20, 20, 460, 100, 120, rnd)
    }
    // 顶/底框
    cc.fillStyle = '#8a8a8a'; cc.fillRect(0, 0, W, 8); cc.fillRect(0, H - 10, W, 10)
    // 锈迹：从上往下的流痕 + 底部锈斑
    for (let i = 0; i < 60; i++) {
      const x = rnd() * W, y0 = rnd() * H * 0.4, len = 30 + rnd() * 140
      const g = cc.createLinearGradient(0, y0, 0, y0 + len)
      g.addColorStop(0, 'rgba(90,40,14,0.5)'); g.addColorStop(1, 'rgba(90,40,14,0)')
      cc.fillStyle = g; cc.fillRect(x, y0, 1.5 + rnd() * 4, len)
    }
    const bg = cc.createLinearGradient(0, H * 0.7, 0, H)
    bg.addColorStop(0, 'rgba(70,40,20,0)'); bg.addColorStop(1, 'rgba(70,40,20,0.65)')
    cc.fillStyle = bg; cc.fillRect(0, H * 0.7, W, H * 0.3)
    cc.globalAlpha = 0.5; speckle(cc, 0, 0, W, H, 900, rnd, ['#6a3a1a', '#4a2a10', '#909090'], 3); cc.globalAlpha = 1
    return { map: texFrom(c, true), normalMap: texFrom(heightToNormal(h, 4), false) }
  })
}

/** 净化塔 / 核心外壳：深色金属面板、接缝、螺栓、格栅与底部警示带。圆柱 UV：u 绕一圈，v 向上 */
export function techPanelTex() {
  return cached('tech', () => {
    const N = 512, rnd = mulberry32(91)
    const c = canvas(N), h = canvas(N), r = canvas(N)
    const cc = c.getContext('2d')!, hc = h.getContext('2d')!, rc = r.getContext('2d')!
    hc.fillStyle = '#808080'; hc.fillRect(0, 0, N, N)
    rc.fillStyle = '#707070'; rc.fillRect(0, 0, N, N)
    const cols = 4, rows = 3
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = (i / cols) * N, y = (j / rows) * N, w = N / cols, hh = N / rows
      const v = 0.8 + rnd() * 0.35
      cc.fillStyle = `rgb(${Math.round(58 * v)},${Math.round(60 * v)},${Math.round(66 * v)})`
      cc.fillRect(x, y, w, hh)
      // 接缝
      cc.fillStyle = '#08090a'; cc.fillRect(x, y, w, 4); cc.fillRect(x, y, 4, hh)
      hc.fillStyle = '#202020'; hc.fillRect(x, y, w, 5); hc.fillRect(x, y, 5, hh)
      const rg = Math.round(90 + rnd() * 60)
      rc.fillStyle = `rgb(${rg},${rg},${rg})`; rc.fillRect(x + 4, y + 4, w - 4, hh - 4)
      // 螺栓
      for (const [bx, by] of [[x + 14, y + 14], [x + w - 10, y + 14], [x + 14, y + hh - 10], [x + w - 10, y + hh - 10]]) {
        cc.fillStyle = '#8a8c90'; cc.beginPath(); cc.arc(bx, by, 4, 0, 7); cc.fill()
        hc.fillStyle = '#ffffff'; hc.beginPath(); hc.arc(bx, by, 4, 0, 7); hc.fill()
      }
      // 部分面板带格栅
      if (rnd() < 0.35) {
        for (let k = 0; k < 6; k++) {
          const yy = y + hh * 0.3 + k * 12
          cc.fillStyle = '#0b0c0e'; cc.fillRect(x + w * 0.25, yy, w * 0.5, 6)
          hc.fillStyle = '#101010'; hc.fillRect(x + w * 0.25, yy, w * 0.5, 6)
        }
      }
    }
    // 底部警示带（v 低处 = 画布底部）
    const by = N - 46
    cc.fillStyle = '#c99a1c'; cc.fillRect(0, by, N, 30)
    cc.fillStyle = '#111'
    for (let k = -40; k < N + 40; k += 40) { cc.beginPath(); cc.moveTo(k, by); cc.lineTo(k + 20, by); cc.lineTo(k + 50, by + 30); cc.lineTo(k + 30, by + 30); cc.closePath(); cc.fill() }
    // 划痕与锈
    cc.globalAlpha = 0.25
    for (let i = 0; i < 160; i++) { cc.strokeStyle = rnd() < 0.6 ? '#a0a4aa' : '#4a2a14'; cc.lineWidth = 1; cc.beginPath(); const x = rnd() * N, y = rnd() * N; cc.moveTo(x, y); cc.lineTo(x + (rnd() - 0.5) * 30, y + (rnd() - 0.5) * 8); cc.stroke() }
    cc.globalAlpha = 1
    wear(cc, 0, by, N, 30, 80, rnd)
    return { map: texFrom(c, true, [1, 1]), normalMap: texFrom(heightToNormal(h, 3), false, [1, 1]), roughnessMap: texFrom(r, false, [1, 1]) }
  })
}

/** 用不同的重复次数复用同一张贴图（共享图像，只克隆采样参数） */
export function repeatTex<T extends PropTex>(t: T, rx: number, ry: number): PropTex {
  const f = (x?: THREE.Texture) => {
    if (!x) return undefined
    const y = x.clone()
    y.wrapS = y.wrapT = THREE.RepeatWrapping
    y.repeat.set(rx, ry)
    y.needsUpdate = true
    return y
  }
  return { map: f(t.map)!, normalMap: f(t.normalMap)!, roughnessMap: f(t.roughnessMap) }
}
