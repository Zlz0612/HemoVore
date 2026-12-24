// 镇魔台地面：青石板、山道条石、中央的镇魔阵图。全部用 Canvas 画，没有外部贴图。
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { ArenaDef } from '../../game/arena'
import { THEME } from '../../theme'
import { mulberry32 } from '../layout'
import { shared } from '../materials'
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

function formationTex(glyphs: string[]) {
  const stone = canvasTex(PX, PX, (c) => {
    const rnd = mulberry32(5)
    c.translate(PX / 2, PX / 2)
    c.fillStyle = '#1b2427'; c.beginPath(); c.arc(0, 0, R * S, 0, TAU); c.fill()
    // 扇形石板，一圈一圈铺
    const rings: [number, number, number, number][] = [[0, 2.6, 1, 3], [2.6, 4.5, 12, 1], [4.5, 6.8, 18, 0], [6.8, 9, 24, 1], [9, 9.6, 48, 7], [9.6, 11.8, 32, 0], [11.8, 14, 36, 1], [14, 15.4, 44, 5]]
    rings.forEach(([r0, r1, n, lift], k) => {
      for (let i = 0; i < n; i++) {
        const gap = n > 1 ? 0.035 / ((r0 + r1) / 2) : 0, a0 = ((i + (k % 2) / 2) / n) * TAU + gap, a1 = ((i + 1 + (k % 2) / 2) / n) * TAU - gap
        c.fillStyle = slate(rnd, lift); c.beginPath()
        c.arc(0, 0, (r1 - 0.035) * S, a0, a1); c.arc(0, 0, Math.max(0, r0 + 0.035) * S, a1, a0, true); c.closePath(); c.fill()
        c.strokeStyle = 'rgba(190,215,215,.12)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, (r1 - 0.06) * S, a0, a1); c.stroke()
      }
    })
    // 刻痕：先描一道浅边，再压深槽
    c.save(); c.translate(2, 2); formationLines(c, ['rgba(170,200,198,.22)', 'rgba(170,200,198,.22)', 'rgba(170,200,198,.16)'], glyphs); c.restore()
    formationLines(c, ['rgba(8,18,20,.78)', 'rgba(8,18,20,.7)', 'rgba(8,18,20,.6)'], glyphs)
    rift(c, 'rgba(6,10,12,.9)', 0.13)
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
    c.filter = `blur(${0.16 * S}px)`; formationLines(c, ['rgb(120,0,0)', 'rgb(0,120,0)', 'rgb(0,0,120)'], glyphs); c.filter = 'none'
    formationLines(c, ['rgb(225,0,0)', 'rgb(0,225,0)', 'rgb(0,0,200)'], glyphs)
    c.globalCompositeOperation = 'source-over'
    rift(c, '#000', 0.34)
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
function makePaving(map: THREE.Texture, noise: THREE.Texture, meters: number, tint: string, below: number) {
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
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 1.0, 0.84), smoothstep(0.58, 0.85, gn(vGround * 0.19 + 31.0)) * 0.5);`)
  }
  m.customProgramCacheKey = () => 'paving' + meters
  return m
}

/** 阵图：石面 + 自发光遮罩，一次绘制。最亮处约 0.3，低于辉光阈值，也远低于红圈（2.6） */
function makeFormation(glyphs: string[]) {
  const { stone, mask } = formationTex(glyphs)
  const pulse = { value: new THREE.Vector3() }
  const m = new THREE.MeshStandardMaterial({ map: stone, color: '#bcc5c7', emissive: '#ffffff', emissiveMap: mask, roughness: 0.92, metalness: 0, transparent: true, depthWrite: false })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPulse = pulse
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPulse;')
      .replace('#include <emissivemap_fragment>', `
        float lit = dot(texture2D(emissiveMap, vEmissiveMapUv).rgb, uPulse);
        totalEmissiveRadiance = vec3(0.10, 0.80, 0.63) * lit;`)
  }
  m.customProgramCacheKey = () => 'formation'
  return { m, pulse }
}

export function Ground({ A }: { A: ArenaDef }) {
  const { base, road, plaza, form, disc } = useMemo(() => {
    const glyphs = THEME.signs.filter((s) => s.length === 1) // 道、镇、戒、禁
    const noise = noiseTex(), flat = slabs(1024, 256, 128, 11, 0), long = slabs(1024, 128, 256, 23, -2)
    return {
      base: makePaving(long, noise, 6, '#5b6664', 2),
      road: makePaving(long, noise, 8, '#a9b2b4', 1),
      plaza: makePaving(flat, noise, 8, '#bac3c5', 0),
      form: makeFormation(glyphs),
      disc: new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2),
    }
  }, [])
  useFrame(() => {
    // 约 6 秒一次呼吸；符文和阵眼依次错后，像一口气从中央传到外圈
    const t = shared.time.value * 1.05, b = (d: number) => 0.5 + 0.5 * Math.sin(t - d)
    form.pulse.value.set(0.13 + 0.17 * b(0.5), 0.14 + 0.22 * b(1.1), 0.14 + 0.2 * b(0))
  })
  const roads = A.regions.filter((g) => g.kind === 'road'), plazas = A.regions.filter((g) => g.kind === 'plaza')
  return (
    <group>
      {/* 三层都不透明，按广场、山道、外围的次序画，还要排在角色和建筑后面：被盖住的像素不再着色 */}
      <mesh rotation-x={-Math.PI / 2} material={base} renderOrder={3}><planeGeometry args={[400, 400]} /></mesh>
      {[...roads.map((g) => ({ g, y: 0.006, m: road, o: 2 })), ...plazas.map((g) => ({ g, y: 0.012, m: plaza, o: 1 }))].map(({ g: { r: [x0, x1, z0, z1] }, y, m, o }, i) => (
        // 两条山道在广场底下相交，错开一点高度避免闪烁
        <mesh key={i} rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, y - (i === 0 ? 0.003 : 0), (z0 + z1) / 2]} material={m} renderOrder={o}><planeGeometry args={[x1 - x0, z1 - z0]} /></mesh>
      ))}
      <mesh geometry={disc} material={form.m} position-y={0.016} renderOrder={-2} />
    </group>
  )
}
