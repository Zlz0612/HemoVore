// 写实版材质：Poly Haven CC0 PBR 贴图 + 世界坐标贴图映射（不依赖模型 UV，适合实例化的方盒建筑、路缘、路障）
import * as THREE from 'three'
import { shared } from './materials'

THREE.Cache.enabled = true // 同一张图被多个材质引用时只下载一次

const BASE = import.meta.env.BASE_URL + 'tex/'
const loader = new THREE.TextureLoader()
const cache = new Map<string, THREE.Texture>()
type Kind = 'diff' | 'nor' | 'arm'

export function tex(name: string, kind: Kind, repeat = 1) {
  const key = `${name}|${kind}|${repeat}`
  let t = cache.get(key)
  if (!t) {
    t = loader.load(`${BASE}${name}_${kind}.webp`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat, repeat)
    t.anisotropy = 8
    t.colorSpace = kind === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace
    cache.set(key, t)
  }
  return t
}

export const HDRI_URL = BASE + 'modern_buildings_night.hdr'

const NOISE = /* glsl */ `
float rHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(rHash(i), rHash(i+vec2(1,0)), u.x), mix(rHash(i+vec2(0,1)), rHash(i+vec2(1,1)), u.x), u.y); }
float rFbm(vec2 p){ float v = 0., a = .5; for(int i=0;i<4;i++){ v += a*rNoise(p); p = p*2.03 + 17.1; a *= .5; } return v; }
`

const VERT_HEAD = /* glsl */ `#include <common>
varying vec3 vWPos; varying vec3 vWNrm; varying float vSeed;`
const VERT_BODY = /* glsl */ `#include <worldpos_vertex>
  #ifdef USE_INSTANCING
    mat4 rM = modelMatrix * instanceMatrix;
  #else
    mat4 rM = modelMatrix;
  #endif
  vWPos = (rM * vec4(transformed, 1.0)).xyz;
  vWNrm = normalize(mat3(rM) * objectNormal);
  vSeed = fract(sin(dot(rM[3].xz, vec2(12.9898, 78.233))) * 43758.5453);`

export interface WorldPBROpts {
  /** 侧面贴图（Poly Haven 名） */
  side: string
  /** 第二种侧面贴图，按实例随机二选一 */
  sideB?: string
  /** 顶面贴图，缺省用侧面 */
  top?: string
  /** 一张贴图覆盖多少米 */
  scale: number
  topScale?: number
  /** 程序化窗户（建筑用） */
  windows?: boolean
  /** 雨后积水（地面用） */
  wet?: boolean
  tint?: THREE.ColorRepresentation
  normalScale?: number
  /** 金属度倍率（默认 1）。刷漆的金属表面要调低，否则夜景里只反射黑色天空 */
  metal?: number
}

/** 世界坐标映射的 PBR 材质。只适合轴对齐的面（方盒、地面），法线按面朝向构造切线空间。 */
export function makeWorldPBR(o: WorldPBROpts) {
  const m = new THREE.MeshStandardMaterial({ color: o.tint ?? '#ffffff', roughness: 1, metalness: o.metal ?? 1 })
  const sB = o.sideB ?? o.side
  const top = o.top ?? o.side
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: shared.time,
      tAd: { value: tex(o.side, 'diff') }, tAn: { value: tex(o.side, 'nor') }, tAa: { value: tex(o.side, 'arm') },
      tBd: { value: tex(sB, 'diff') }, tBn: { value: tex(sB, 'nor') }, tBa: { value: tex(sB, 'arm') },
      tTd: { value: tex(top, 'diff') }, tTn: { value: tex(top, 'nor') }, tTa: { value: tex(top, 'arm') },
      uScale: { value: o.scale }, uTopScale: { value: o.topScale ?? o.scale }, uNScale: { value: o.normalScale ?? 1 },
    })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', VERT_HEAD)
      .replace('#include <worldpos_vertex>', VERT_BODY)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWPos; varying vec3 vWNrm; varying float vSeed;
        uniform float uTime, uScale, uTopScale, uNScale;
        uniform sampler2D tAd, tAn, tAa, tBd, tBn, tBa, tTd, tTn, tTa;
        ${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 rN = normalize(vWNrm);
        bool rSide = abs(rN.y) < 0.5;
        vec2 rG; vec3 rT; vec3 rB;
        if (!rSide) { rG = vec2(vWPos.x, -vWPos.z); rT = vec3(1., 0., 0.); rB = vec3(0., 0., -1.); }
        else if (abs(rN.x) > 0.5) { float s = sign(rN.x); rG = vec2(-s * vWPos.z, vWPos.y); rT = vec3(0., 0., -s); rB = vec3(0., 1., 0.); }
        else { float s = sign(rN.z); rG = vec2(s * vWPos.x, vWPos.y); rT = vec3(s, 0., 0.); rB = vec3(0., 1., 0.); }
        vec2 rUv = rG / (rSide ? uScale : uTopScale);
        vec3 rAlb; vec3 rArm; vec3 rNt;
        if (!rSide) { rAlb = texture2D(tTd, rUv).rgb; rArm = texture2D(tTa, rUv).rgb; rNt = texture2D(tTn, rUv).xyz; }
        else if (vSeed > 0.55) { rAlb = texture2D(tBd, rUv).rgb; rArm = texture2D(tBa, rUv).rgb; rNt = texture2D(tBn, rUv).xyz; }
        else { rAlb = texture2D(tAd, rUv).rgb; rArm = texture2D(tAa, rUv).rgb; rNt = texture2D(tAn, rUv).xyz; }
        // 大尺度明暗变化，打散贴图重复感
        rAlb *= 0.78 + 0.44 * rFbm(rG * 0.045 + vSeed * 13.0);
        diffuseColor.rgb *= rAlb;
        float rWet = 0.0;
        float rWin = 0.0; float rLit = 0.0; vec3 rWinCol = vec3(0.);
        ${o.wet ? /* glsl */ `
        if (!rSide) {
          float pud = rFbm(vWPos.xz * 0.09 + 3.1);
          rWet = smoothstep(0.63, 0.7, pud);
          float damp = smoothstep(0.5, 0.64, pud);
          diffuseColor.rgb *= mix(1.0, 0.82, damp) * mix(1.0, 0.6, rWet);
        }` : ''}
        ${o.windows ? /* glsl */ `
        if (rSide && vWPos.y > 0.2) {
          vec2 cs = vec2(2.6, 3.4);
          vec2 cell = floor(rG / cs);
          vec2 f = fract(rG / cs);
          float gf = step(vWPos.y, 3.4); // 底层：通铺落地窗（店面）
          float wx = mix(step(0.2, f.x) * step(f.x, 0.8), step(0.04, f.x) * step(f.x, 0.96), gf);
          float wy = mix(step(0.28, f.y) * step(f.y, 0.8), step(0.08, f.y) * step(f.y, 0.78), gf);
          rWin = wx * wy;
          float lit = step(0.6 + vSeed * 0.25, rHash(cell + vSeed * 91.0));
          lit = max(lit, gf * step(0.45, rHash(cell * 2.1 + vSeed)));
          float flick = 0.9 + 0.1 * sin(uTime * (1.5 + rHash(cell) * 4.0) + rHash(cell.yx) * 20.0);
          vec3 warm = vec3(1.0, 0.66, 0.38), cool = vec3(0.55, 0.72, 1.0);
          vec3 wc = mix(warm, cool, step(0.72, rHash(cell * 1.3 + 7.0)));
          // 室内深度感：窗口下部更亮（灯光照到窗台），上部被窗帘遮挡
          float interior = mix(0.35, 1.0, smoothstep(0.85, 0.3, f.y)) * (0.6 + 0.4 * rHash(cell * 3.7));
          rLit = lit * rWin;
          rWinCol = wc * interior * flick * mix(1.3, 2.2, gf);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.018), rWin);
          // 窗框阴影
          float frame = rWin * (1.0 - step(0.03, min(min(f.x - mix(0.2, 0.04, gf), mix(0.8, 0.96, gf) - f.x), min(f.y - mix(0.28, 0.08, gf), mix(0.8, 0.78, gf) - f.y)) ));
          diffuseColor.rgb *= 1.0 - frame * 0.5;
        }` : ''}
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        float roughnessFactor = roughness * rArm.g;
        roughnessFactor = mix(roughnessFactor, 0.05, max(rWet, rWin));`)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `
        float metalnessFactor = metalness * rArm.b * (1.0 - rWin);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 rTn = rNt * 2.0 - 1.0;
        rTn.xy *= uNScale * (1.0 - max(rWet, rWin));
        vec3 rNw = normalize(rT * rTn.x + rB * rTn.y + rN * rTn.z);
        normal = normalize((viewMatrix * vec4(rNw, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += rWinCol * rLit;`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= rArm.r;
        reflectedLight.indirectSpecular *= mix(rArm.r, 1.4, max(rWet, rWin * 0.5));
        // 积水反射去色：HDRI 里的钠灯偏黄绿，直接反射会像一滩荧光液
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(dot(reflectedLight.indirectSpecular, vec3(0.3, 0.5, 0.2))) * vec3(0.9, 0.95, 1.1), rWet * 0.8);`)
  }
  // 着色器代码随选项变化（窗户/积水），程序缓存键要区分开，否则会复用别的变体
  m.customProgramCacheKey = () => `wpbr-${o.windows ? 1 : 0}${o.wet ? 1 : 0}`
  return m
}

/** 普通 UV 的 PBR 材质（有正常 UV 的网格用） */
export function makeUvPBR(name: string, repeat: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({
    map: tex(name, 'diff', repeat),
    normalMap: tex(name, 'nor', repeat),
    roughnessMap: tex(name, 'arm', repeat),
    metalnessMap: tex(name, 'arm', repeat),
    aoMap: tex(name, 'arm', repeat),
    roughness: 1,
    metalness: 1,
    ...extra,
  })
}
