// 修仙模型的公用件：带顶点色的几何体拼合、布料材质、常用形状。
// 顶点属性 color = 本色（线性），aGlow = 自发光强度。一个部位不管用了几种颜色，都只占一次绘制。
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { shared } from '../materials'

export type V3 = [number, number, number]

/** 配色。只放角色共用的颜色，敌人各自的门派色在主题文件里 */
export const INK = {
  robe: '#15171f', robeEdge: '#262a36', lining: '#3a2560', cyan: '#4fe0c0', moon: '#dfe9ea',
  skin: '#d8b79a', hair: '#0d0e14', jade: '#8fd8c0', wood: '#6b4526', darkWood: '#3a2415',
  steel: '#b9c6cc', gold: '#d9a441', darkGold: '#7c5418', stone: '#7d8486', paper: '#e9c65a', cinnabar: '#c23a22',
} as const

export interface Part {
  g: THREE.BufferGeometry
  color: THREE.ColorRepresentation
  /** 自发光强度：0 不发光，1 = 本色亮度，大于 1.5 左右开始有辉光 */
  glow?: number
}

/** 合并完全相同的顶点。三角形和外观不变，顶点着色器少跑一半以上 */
export function weld(g: THREE.BufferGeometry) {
  const w = mergeVertices(g, 1e-4)
  g.dispose()
  return w
}

/** 只上传属性里前 n 个实例 */
const ranges = new WeakMap<THREE.BufferAttribute, { start: number; count: number }>()
export function sendAttr(a: THREE.BufferAttribute, n: number) {
  let r = ranges.get(a)
  if (!r) ranges.set(a, r = { start: 0, count: 0 })
  r.start = 0; r.count = n * a.itemSize
  a.updateRanges.length = 0; a.updateRanges.push(r)
  a.needsUpdate = true
}
/**
 * 把前 n 个实例交给显卡：只上传用到的部分；一个都没有时整个不画，也不上传。
 * 头几帧（warm）空着也画一遍，让着色器在开局前就编译好。
 */
export function send(m: THREE.InstancedMesh, n: number, warm = false) {
  m.count = n; m.visible = n > 0 || warm
  if (n === 0) return
  sendAttr(m.instanceMatrix, n)
  if (m.instanceColor) sendAttr(m.instanceColor, n)
}

/** 拼成一个几何体，写入 color 和 aGlow。会接管并释放传入的几何体。之后还要按零件顺序加属性的，先不合并顶点 */
export function build(parts: Part[], merge = true): THREE.BufferGeometry {
  const c = new THREE.Color()
  const list = parts.map(({ g, color, glow = 0 }) => {
    const src = g.index ? g.toNonIndexed() : g
    if (src !== g) g.dispose()
    const n = src.attributes.position.count
    if (!src.attributes.normal) src.computeVertexNormals()
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', src.attributes.position)
    out.setAttribute('normal', src.attributes.normal)
    c.set(color)
    const col = new Float32Array(n * 3), gl = new Float32Array(n).fill(glow)
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b }
    out.setAttribute('color', new THREE.BufferAttribute(col, 3))
    out.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1))
    return out
  })
  const m = mergeGeometries(list, false)
  if (!m) throw new Error('mergeGeometries: attribute mismatch')
  return merge ? weld(m) : m
}

// ───────── 形状。都返回新几何体，可以继续链式 translate / rotate / scale ─────────
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
export const ball = (r: number, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs)
/** 上半径、下半径、高；以中心为原点 */
export const tube = (top: number, bottom: number, h: number, seg = 10, open = false) => new THREE.CylinderGeometry(top, bottom, h, seg, 1, open)
export const cone = (r: number, h: number, seg = 8) => new THREE.ConeGeometry(r, h, seg)
export const ring = (r: number, t: number, seg = 24, ts = 6) => new THREE.TorusGeometry(r, t, ts, seg)

/** 旋转体：[半径, 高度] 从下到上。用来做收腰的躯干、葫芦、香炉这类 */
export const lathe = (pts: [number, number][], seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg)

/**
 * 弧形布片：绕 Y 轴的一段扇形裙片，从 y0（上）到 y1（下），半径从 r0 到 r1，带厚度，正反面都有。
 * a0 / a1 是起止角，0 = 正前方（+Z），正方向朝 +X。hem 让下沿参差（破损的袍角）。
 */
export function panel(o: { y0: number; y1: number; r0: number; r1: number; a0: number; a1: number; seg?: number; rows?: number; flat?: number; hem?: (u: number) => number; bulge?: number; thick?: number }) {
  const { y0, y1, r0, r1, a0, a1, seg = 5, rows = 3, flat = 1, hem, bulge = 0, thick = 0.02 } = o
  const pos: number[] = [], idx: number[] = []
  for (const side of [0, 1]) {
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const u = i / seg, v = j / rows, a = a0 + (a1 - a0) * u
      const r = r0 + (r1 - r0) * v + Math.sin(v * Math.PI) * bulge - side * thick
      const bottom = y1 + (hem ? hem(u) : 0)
      pos.push(Math.sin(a) * r, y0 + (bottom - y0) * v, Math.cos(a) * r * flat)
    }
  }
  const w = seg + 1, off = w * (rows + 1)
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1
    idx.push(a, c, b, b, c, d)
    idx.push(off + a, off + b, off + c, off + b, off + d, off + c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** 平面轮廓挤出成薄片（刀身、镰刃、符纸、剑）。轮廓在 XY 平面，厚度沿 Z、以 z=0 居中 */
export function plate(draw: (s: THREE.Shape) => void, depth = 0.05, bevel = 0.02, curve = 8) {
  const s = new THREE.Shape()
  draw(s)
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: curve })
  g.translate(0, 0, -depth / 2)
  return g
}

/**
 * 直剑，握持点在原点，剑尖朝 -Y，剑脊在 X 方向（刃宽沿 X，厚度沿 Z）。
 * len = 从护手到剑尖。返回零件列表，方便和别的部件一起 build。
 */
export function swordParts(o: { len: number; w?: number; blade?: string; guard?: string; grip?: string; glow?: number; tassel?: string }): Part[] {
  const { len, w = 0.07, blade = INK.steel, guard = INK.gold, grip = INK.darkWood, glow = 0, tassel } = o
  const parts: Part[] = [
    // 四棱剑身：压扁的四边锥台 + 剑尖
    { g: tube(w * 0.8, w, len * 0.86, 4).rotateY(Math.PI / 4).scale(1.35, 1, 0.42).rotateX(Math.PI).translate(0, -0.12 - len * 0.43, 0), color: blade, glow },
    { g: cone(w * 0.8, len * 0.14, 4).rotateY(Math.PI / 4).scale(1.35, 1, 0.42).rotateX(Math.PI).translate(0, -0.12 - len * 0.93, 0), color: blade, glow },
    { g: box(w * 5, 0.06, w * 1.7).translate(0, -0.1, 0), color: guard },
    { g: tube(w * 0.42, w * 0.42, 0.3, 6).translate(0, 0.06, 0), color: grip },
    { g: ball(w * 0.62, 6, 5).translate(0, 0.24, 0), color: guard },
  ]
  if (tassel) parts.push({ g: cone(w * 0.7, 0.26, 5).translate(0, 0.42, 0), color: tassel })
  return parts
}

// ───────── 材质 ─────────
export interface ClothOpts {
  roughness?: number; metalness?: number
  /** 轮廓光颜色（线性）和强度：深色衣服在夜里靠它从背景里分出来 */
  rim?: V3; rimPower?: number
  /** 环境自亮：本色乘这个数加到自发光里，保证背光面看得见 */
  ambient?: number
  side?: THREE.Side
  /**
   * 实例状态：几何体上要有 InstancedBufferAttribute aState(vec3) =
   * x 受击闪白 0~1，y 尸体变暗 0~1，z 发光倍率（1 = 正常）
   */
  state?: boolean
  /** 顶点着色器里改 transformed 的 GLSL（布料摆动）。可用 uTime 和 extra 里声明的 uniform */
  vertex?: string
  extra?: Record<string, THREE.IUniform>
  extraDecl?: string
}

/**
 * 顶点色材质：读 color 和 aGlow，带轮廓光。返回材质和可以每帧改的 uniform：
 * flash（整体闪白 0~1）、glow（发光倍率）、tint（发光颜色的乘数，用来整体变色，比如首领转赤金）。
 */
export function makeCloth(o: ClothOpts = {}) {
  const { roughness = 0.7, metalness = 0.05, rim = [0.35, 0.55, 0.6], rimPower = 2.4, ambient = 0.18, side = THREE.FrontSide, state = false, vertex = '', extra = {}, extraDecl = '' } = o
  const u = {
    flash: { value: 0 }, glow: { value: 1 }, tint: { value: new THREE.Color(1, 1, 1) }, body: { value: new THREE.Color(1, 1, 1) }, rim: { value: new THREE.Vector3(...rim) },
  }
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, side })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: shared.time, uFlash: u.flash, uGlow: u.glow, uTint: u.tint, uBody: u.body, uRim: u.rim }, extra)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aGlow; varying float vGlow; uniform float uTime;
        ${state ? 'attribute vec3 aState; varying vec3 vState;' : ''}
        ${extraDecl}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = aGlow; ${state ? 'vState = aState;' : ''}
        ${vertex}`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vGlow; uniform float uFlash, uGlow; uniform vec3 uTint, uBody, uRim;
        ${state ? 'varying vec3 vState;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 baseCol = diffuseColor.rgb;
        diffuseColor.rgb *= mix(uBody, vec3(1.0), clamp(vGlow, 0.0, 1.0));
        ${state ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(0.3, 0.36, 0.38), vState.y);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimK = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${rimPower.toFixed(2)});
        float alive = ${state ? '1.0 - vState.y' : '1.0'};
        totalEmissiveRadiance += diffuseColor.rgb * ${ambient.toFixed(3)} + (diffuseColor.rgb * 0.9 + uRim) * rimK * (0.25 + 0.75 * alive);
        totalEmissiveRadiance += baseCol * uTint * vGlow * uGlow * ${state ? 'vState.z * alive' : '1.0'};
        float flashK = ${state ? 'max(uFlash, vState.x)' : 'uFlash'};
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.95, 0.98, 1.0), flashK * 0.62);`)
  }
  // onBeforeCompile 里拼进了选项，必须参与缓存键，否则不同选项的材质会共用同一段着色器
  const key = JSON.stringify([rimPower, ambient, state, vertex, extraDecl])
  m.customProgramCacheKey = () => 'cloth|' + key
  return { m, u }
}

/** 纯发光材质（剑影、光轮、法阵）：颜色可超过 1，触发辉光 */
export const makeGlow = (r: number, g: number, b: number, o: { opacity?: number; additive?: boolean; side?: THREE.Side } = {}) => new THREE.MeshBasicMaterial({
  color: new THREE.Color(r, g, b), toneMapped: false, side: o.side ?? THREE.FrontSide,
  ...(o.additive ? { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: o.opacity ?? 1 } : {}),
})
