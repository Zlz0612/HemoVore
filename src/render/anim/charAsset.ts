// 烘焙动画角色：加载 scripts/build-characters.mjs 产出的角色包，
// 提供 GPU 实例化蒙皮材质 + CPU 端的骨骼采样（挂武器、特效用）
import * as THREE from 'three'

export interface ClipMeta { start: number; frames: number; dur: number; loop: boolean }
export interface CharAsset {
  name: string
  geometry: THREE.BufferGeometry
  bake: THREE.DataTexture
  bones: number
  height: number
  clips: Record<string, ClipMeta>
  attach: Record<string, number>
  /** 挂点骨骼的 CPU 矩阵数据：attachKey → frames*12 */
  attachRows: Record<string, Float32Array>
  maps: { diff?: THREE.Texture; nor?: THREE.Texture; spec?: THREE.Texture }
}

const BASE = import.meta.env.BASE_URL + 'chars/'
const cache = new Map<string, Promise<CharAsset>>()

const ARR = { Float32Array, Uint16Array, Uint32Array, Uint8Array } as const

export function loadChar(name: string): Promise<CharAsset> {
  let p = cache.get(name)
  if (!p) {
    p = (async () => {
      const [meta, bin] = await Promise.all([
        fetch(`${BASE}${name}.json`).then((r) => r.json()),
        fetch(`${BASE}${name}.bin`).then((r) => r.arrayBuffer()),
      ])
      const get = (k: string) => {
        const l = meta.layout[k]
        const C = ARR[l.type as keyof typeof ARR]
        return new C(bin, l.offset, l.length)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(get('position'), 3))
      g.setAttribute('normal', new THREE.BufferAttribute(get('normal'), 3))
      g.setAttribute('uv', new THREE.BufferAttribute(get('uv'), 2))
      g.setAttribute('skinIndex', new THREE.BufferAttribute(get('skinIndex'), 4))
      g.setAttribute('skinWeight', new THREE.BufferAttribute(get('skinWeight'), 4, true))
      g.setIndex(new THREE.BufferAttribute(get('index'), 1))
      g.computeBoundingSphere()
      g.boundingSphere!.radius *= 3 // 动画会让模型超出绑定姿势的包围球

      const halfs = get('bake') as Uint16Array
      const bake = new THREE.DataTexture(halfs, meta.bones * 3, meta.frames, THREE.RGBAFormat, THREE.HalfFloatType)
      bake.minFilter = bake.magFilter = THREE.NearestFilter
      bake.generateMipmaps = false
      bake.needsUpdate = true

      const attachRows: Record<string, Float32Array> = {}
      const B = meta.bones
      // 挂点：预先乘上绑定姿势坐标系，得到「骨骼当前坐标系」（平移列 = 骨骼位置）
      const fm = new THREE.Matrix4(), bind = new THREE.Matrix4()
      for (const [k, b] of Object.entries(meta.attach as Record<string, number>)) {
        bind.fromArray(meta.attachBind[k])
        const out = new Float32Array(meta.frames * 12)
        for (let f = 0; f < meta.frames; f++) {
          const r = (f * B + b) * 12, h = (i: number) => THREE.DataUtils.fromHalfFloat(halfs[r + i])
          fm.set(h(0), h(1), h(2), h(3), h(4), h(5), h(6), h(7), h(8), h(9), h(10), h(11), 0, 0, 0, 1).multiply(bind)
          const e = fm.elements
          out.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], f * 12)
        }
        attachRows[k] = out
      }

      const tl = new THREE.TextureLoader()
      const maps: CharAsset['maps'] = {}
      for (const [k, file] of Object.entries(meta.tex as Record<string, string>)) {
        const t = tl.load(BASE + file)
        t.colorSpace = k === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace
        t.anisotropy = 4
        t.flipY = true
        maps[k as keyof CharAsset['maps']] = t
      }
      return { name, geometry: g, bake, bones: B, height: meta.height, clips: meta.clips, attach: meta.attach, attachRows, maps }
    })()
    cache.set(name, p)
  }
  return p
}

// ───────── 采样 ─────────
/** 片段 + 时间 → [行0, 行1, 插值] */
export function clipRows(a: CharAsset, key: string, time: number, out: Float32Array | number[], o = 0) {
  const c = a.clips[key]
  const last = c.frames - 1
  let x = (time / c.dur) * last
  if (c.loop) x = ((x % last) + last) % last
  else x = Math.min(Math.max(x, 0), last)
  const i0 = Math.floor(x)
  out[o] = c.start + i0
  out[o + 1] = c.start + Math.min(i0 + 1, last)
  out[o + 2] = x - i0
}

const _a = new THREE.Matrix4(), _b = new THREE.Matrix4()
function rowMat(rows: Float32Array, r: number, m: THREE.Matrix4) {
  const e = rows, i = r * 12
  return m.set(e[i], e[i + 1], e[i + 2], e[i + 3], e[i + 4], e[i + 5], e[i + 6], e[i + 7], e[i + 8], e[i + 9], e[i + 10], e[i + 11], 0, 0, 0, 1)
}
/** 挂点骨骼在角色模型空间里的坐标系（平移 = 骨骼位置，单位缩放） */
export function sampleAttach(a: CharAsset, key: string, r0: number, r1: number, t: number, out: THREE.Matrix4) {
  const rows = a.attachRows[key]
  rowMat(rows, r0, _a); rowMat(rows, r1, _b)
  const ea = _a.elements, eb = _b.elements, eo = out.elements
  for (let i = 0; i < 16; i++) eo[i] = ea[i] + (eb[i] - ea[i]) * t
  return out
}

// ───────── 材质 ─────────
const SKIN_HEAD = /* glsl */ `
uniform highp sampler2D uBake;
attribute vec4 aPoseA; // 当前姿势：行0, 行1, 插值, 上一姿势的权重
attribute vec4 aPoseB; // 上一姿势：行0, 行1, 插值, 受击闪白
varying float vFlash;
mat4 bakeBone(int b, int row) {
  int x = b * 3;
  vec4 r0 = texelFetch(uBake, ivec2(x, row), 0);
  vec4 r1 = texelFetch(uBake, ivec2(x + 1, row), 0);
  vec4 r2 = texelFetch(uBake, ivec2(x + 2, row), 0);
  return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
}
mat4 posedBone(int b, vec3 p) {
  mat4 a = bakeBone(b, int(p.x));
  return a + (bakeBone(b, int(p.y)) - a) * p.z;
}
mat4 bakedSkin() {
  ivec4 bi = ivec4(skinIndex);
  vec4 w = skinWeight;
  mat4 m = w.x * posedBone(bi.x, aPoseA.xyz) + w.y * posedBone(bi.y, aPoseA.xyz);
  if (w.z > 0.0) m += w.z * posedBone(bi.z, aPoseA.xyz);
  if (w.w > 0.0) m += w.w * posedBone(bi.w, aPoseA.xyz);
  if (aPoseA.w > 0.002) {
    mat4 n = w.x * posedBone(bi.x, aPoseB.xyz) + w.y * posedBone(bi.y, aPoseB.xyz);
    if (w.z > 0.0) n += w.z * posedBone(bi.z, aPoseB.xyz);
    if (w.w > 0.0) n += w.w * posedBone(bi.w, aPoseB.xyz);
    m = m + (n - m) * aPoseA.w;
  }
  return m;
}
`

function patchSkin(sh: THREE.WebGLProgramParametersWithUniforms, bake: THREE.DataTexture, withNormal: boolean) {
  sh.uniforms.uBake = { value: bake }
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 skinIndex;\nattribute vec4 skinWeight;\n' + SKIN_HEAD)
  if (withNormal) {
    sh.vertexShader = sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'mat4 bSkin = bakedSkin();\nvec3 objectNormal = normalize(mat3(bSkin) * normal);\n#ifdef USE_TANGENT\nvec3 objectTangent = mat3(bSkin) * tangent.xyz;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (bSkin * vec4(position, 1.0)).xyz;\nvFlash = aPoseB.w;')
  } else {
    sh.vertexShader = sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (bakedSkin() * vec4(position, 1.0)).xyz;\nvFlash = aPoseB.w;')
  }
}

export interface AnimMatOpts { roughness?: number; metalness?: number; rimColor?: THREE.ColorRepresentation; flashColor?: THREE.ColorRepresentation }

/** 实例化蒙皮的 PBR 材质 + 对应的阴影深度材质 */
export function makeAnimMaterials(a: CharAsset, o: AnimMatOpts = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: a.maps.diff ?? null,
    normalMap: a.maps.nor ?? null,
    roughness: o.roughness ?? 0.75,
    metalness: o.metalness ?? 0.05,
  })
  const flash = new THREE.Color(o.flashColor ?? '#ff3020')
  m.onBeforeCompile = (sh) => {
    patchSkin(sh, a.bake, true)
    sh.uniforms.uSpec = { value: a.maps.spec ?? null }
    sh.uniforms.uFlashCol = { value: flash }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vFlash;\nuniform vec3 uFlashCol;\n${a.maps.spec ? 'uniform sampler2D uSpec;' : ''}`)
      .replace('#include <roughnessmap_fragment>', a.maps.spec
        ? '#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.15, 0.45, texture2D(uSpec, vMapUv).r);'
        : '#include <roughnessmap_fragment>')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uFlashCol * vFlash * (0.6 + 1.6 * rimF);`)
  }
  m.customProgramCacheKey = () => 'anim-' + a.name
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depth.onBeforeCompile = (sh) => patchSkin(sh, a.bake, false)
  depth.customProgramCacheKey = () => 'anim-depth-' + a.name
  return { material: m, depth }
}

/** 给几何体挂上实例化的姿势属性（每个 InstancedMesh 一份） */
export function makeAnimGeometry(a: CharAsset, cap: number) {
  const g = new THREE.BufferGeometry()
  for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'] as const) g.setAttribute(k, a.geometry.getAttribute(k))
  g.setIndex(a.geometry.index)
  g.boundingSphere = a.geometry.boundingSphere!.clone()
  const pa = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4)
  const pb = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4)
  pa.setUsage(THREE.DynamicDrawUsage); pb.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('aPoseA', pa)
  g.setAttribute('aPoseB', pb)
  return { geometry: g, poseA: pa, poseB: pb }
}

// ───────── 动画控制器：片段切换时 0.15s 交叉淡化 ─────────
export class AnimCtl {
  key = ''
  time = 0
  prevKey = ''
  prevTime = 0
  fade = 1
  fadeDur = 0.15
  /** 切换片段（同一片段不重置） */
  play(key: string, time = 0, fadeDur = 0.15) {
    if (key === this.key) return false
    if (this.key) { this.prevKey = this.key; this.prevTime = this.time; this.fade = 0; this.fadeDur = fadeDur } else this.fade = 1
    this.key = key
    this.time = time
    return true
  }
  advance(dt: number, rate = 1) {
    this.time += dt * rate
    if (this.fade < 1) { this.prevTime += dt; this.fade = Math.min(1, this.fade + dt / this.fadeDur) }
  }
  /** 写入实例属性 */
  write(a: CharAsset, i: number, poseA: THREE.InstancedBufferAttribute, poseB: THREE.InstancedBufferAttribute, flash: number) {
    const A = poseA.array as Float32Array, B = poseB.array as Float32Array
    clipRows(a, this.key, this.time, A, i * 4)
    const w = this.fade < 1 ? 1 - this.fade * this.fade * (3 - 2 * this.fade) : 0
    A[i * 4 + 3] = w
    if (w > 0) clipRows(a, this.prevKey, this.prevTime, B, i * 4)
    B[i * 4 + 3] = flash
  }
  reset() { this.key = ''; this.prevKey = ''; this.fade = 1; this.time = 0 }
}

const _r = [0, 0, 0]
/** 当前（不含交叉淡化）挂点矩阵 */
export function ctlAttach(a: CharAsset, ctl: AnimCtl, key: string, out: THREE.Matrix4) {
  clipRows(a, ctl.key, ctl.time, _r)
  return sampleAttach(a, key, _r[0], _r[1], _r[2], out)
}

/** 自动找片段里的「出手帧」：挂点骨骼沿某轴的极值时间（秒） */
export function findExtreme(a: CharAsset, clip: string, attachKey: string, axis: 0 | 1 | 2, sign: 1 | -1, from = 0, to = 1) {
  const c = a.clips[clip], rows = a.attachRows[attachKey]
  let best = -Infinity, bestF = 0
  const f0 = Math.floor(from * (c.frames - 1)), f1 = Math.ceil(to * (c.frames - 1))
  for (let f = f0; f <= f1; f++) {
    const v = rows[(c.start + f) * 12 + axis * 4 + 3] * sign
    if (v > best) { best = v; bestF = f }
  }
  return (bestF / (c.frames - 1)) * c.dur
}
