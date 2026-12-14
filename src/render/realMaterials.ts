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
        ${o.windows ? /* glsl */ `
        if (rSide) {
          // 墙脚溅泥 + 窗下雨水流痕
          diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(0.0, 2.4, vWPos.y));
          float streak = rNoise(vec2(rG.x * 2.2 + vSeed * 31.0, rG.y * 0.07));
          diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.55, 0.9, streak) * smoothstep(3.0, 6.0, vWPos.y);
        }` : ''}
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

// ───────── 地面 ─────────
// 地面图案：直接在着色器里按世界坐标画，任何距离都是锐利的。
// 输出：pAlt 铺第二种石材 / pPaint+pPaintCol 油漆 / pSeam 接缝 / pPanel 面板编号（随机色差）/ pEmis 自发光
const PATTERNS: Record<number, string> = {
  // 第一关 中央广场：浅色石材分隔带 + 中心双环与放射铺装 + 圆心深色徽石
  1: /* glsl */ `
    float r = length(gP);
    float inner = 1.0 - smoothstep(14.8 - aa, 14.8 + aa, r);
    float ring = max(band(abs(r - 9.3), 0.7), band(abs(r - 14.1), 0.7));
    float ang = atan(gP.y, gP.x) / 6.28318 * 24.0;
    float spokes = band(abs(r - 11.7), 1.7) * step(0.5, fract(ang));
    float medal = 1.0 - smoothstep(2.6 - aa, 2.6 + aa, r);
    float medalRing = band(abs(r - 4.4), 0.18) + band(abs(r - 3.2), 0.08);
    vec2 gl = abs(fract(gP / 12.5 + 0.5) - 0.5) * 12.5;
    float grid = band(min(gl.x, gl.y), 0.45) * (1.0 - inner);
    vec2 e = 50.0 - abs(gP);
    float border = band(abs(min(e.x, e.y) - 1.6), 0.7);
    pAlt = clamp(max(max(ring, spokes), max(grid, border)) + medalRing, 0.0, 1.0);
    pPaint = medal; pPaintCol = vec3(0.055, 0.055, 0.06); pPaintRough = 0.22;
    // 分隔带两侧压一道深色缝
    pSeam = max(band(abs(abs(r - 9.3) - 0.7), 0.04), band(abs(abs(r - 14.1) - 0.7), 0.04)) * 0.8;
  `,
  // 第二关 军管检查站：黄色网格禁停区
  2: /* glsl */ `
    vec2 a = abs(gP);
    float m = max(a.x, a.y);
    float box = band(abs(m - 13.0), 0.2);
    float inside = 1.0 - smoothstep(13.0 - aa, 13.0 + aa, m);
    float h1 = band(abs(fract((gP.x + gP.y) / 3.2) - 0.5) * 3.2, 0.14);
    float h2 = band(abs(fract((gP.x - gP.y) / 3.2) - 0.5) * 3.2, 0.14);
    pPaint = max(box, inside * max(h1, h2)) * 0.9; pPaintCol = vec3(0.62, 0.42, 0.05); pPaintRough = 0.55;
    vec2 e = 16.0 - a;
    pSeam = band(abs(min(e.x, e.y) - 0.6), 0.05);
  `,
  // 第三关 净化中枢：7m 钢板接缝 + 核心与净化塔周围的警示条纹 + 脉动的红色禁区线
  3: /* glsl */ `
    vec2 cell = floor(gP / 7.0);
    vec2 f = abs(fract(gP / 7.0) - 0.5) * 7.0;
    pSeam = band(3.5 - max(f.x, f.y), 0.06);
    pPanel = rHash(cell + 3.7);
    float r = length(gP);
    float stripes = step(0.5, fract((gP.x + gP.y) / 1.4));
    float hz = band(abs(r - 6.8), 0.6);
    PYLON_FRAMES
    pPaint = hz; pPaintCol = mix(vec3(0.03), vec3(0.75, 0.5, 0.04), stripes); pPaintRough = 0.5;
    float pulse = 0.55 + 0.45 * sin(uTime * 2.2 - r * 0.35);
    pEmis = vec3(3.0, 0.15, 0.1) * band(abs(r - 12.0), 0.07) * pulse;
    vec2 e = 56.0 - abs(gP);
    pPaint = max(pPaint, band(abs(min(e.x, e.y) - 1.2), 0.15));
    pPaintCol = mix(pPaintCol, vec3(0.75, 0.5, 0.04), band(abs(min(e.x, e.y) - 1.2), 0.15));
  `,
}

export interface GroundOpts {
  base: string
  scale: number
  /** 分隔带 / 图案用的第二种石材 */
  alt?: string
  altScale?: number
  altTint?: THREE.ColorRepresentation
  mask: THREE.Texture
  maskE: number
  /** 无明显几何结构的贴图（沥青）开启：两次旋转采样混合，打散重复 */
  stochastic?: boolean
  pattern?: number
  /** 下雨：积水里有雨滴涟漪 */
  rain?: boolean
  /** 修补块：沥青是深色新补丁，石板是颜色略不同的替换块 */
  patchDark?: boolean
  tint?: THREE.ColorRepresentation
  normalScale?: number
  pylons?: [number, number][]
}

export function makeGroundPBR(o: GroundOpts) {
  const m = new THREE.MeshStandardMaterial({ color: o.tint ?? '#ffffff', roughness: 1, metalness: 1 })
  const alt = o.alt ?? o.base
  const pyl = (o.pylons ?? []).map(([x, z]) => /* glsl */ `
    { vec2 q = abs(gP - vec2(${x.toFixed(1)}, ${z.toFixed(1)})); float qm = max(q.x, q.y); hz = max(hz, band(abs(qm - 3.0), 0.35)); }`).join('')
  const pattern = (o.pattern ? PATTERNS[o.pattern] ?? '' : '').replace('PYLON_FRAMES', pyl)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: shared.time,
      tD: { value: tex(o.base, 'diff') }, tN: { value: tex(o.base, 'nor') }, tA: { value: tex(o.base, 'arm') },
      tD2: { value: tex(alt, 'diff') }, tN2: { value: tex(alt, 'nor') }, tA2: { value: tex(alt, 'arm') },
      tMask: { value: o.mask }, uMaskE: { value: o.maskE },
      uScale: { value: o.scale }, uAltScale: { value: o.altScale ?? o.scale }, uNScale: { value: o.normalScale ?? 1 },
      uAltTint: { value: new THREE.Color(o.altTint ?? '#ffffff') },
    })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', VERT_HEAD)
      .replace('#include <worldpos_vertex>', VERT_BODY)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWPos; varying vec3 vWNrm; varying float vSeed;
        uniform float uTime, uScale, uAltScale, uNScale, uMaskE;
        uniform vec3 uAltTint;
        uniform sampler2D tD, tN, tA, tD2, tN2, tA2, tMask;
        ${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 gP = vWPos.xz;
        vec2 gG = vec2(gP.x, -gP.y);
        vec2 uvA = gG / uScale;
        vec4 gM = texture2D(tMask, gG / (2.0 * uMaskE) + 0.5);
        vec3 rAlb = texture2D(tD, uvA).rgb;
        vec3 rArm = texture2D(tA, uvA).rgb;
        vec3 rNt = texture2D(tN, uvA).xyz * 2.0 - 1.0;
        ${o.stochastic ? /* glsl */ `
        {
          // 第二次采样：旋转 37° + 缩放 + 偏移，按低频噪声混合，看不出平铺周期
          vec2 uvB = mat2(0.8, 0.6, -0.6, 0.8) * uvA * 0.83 + vec2(0.31, 0.57);
          float sb = smoothstep(0.3, 0.7, rFbm(gP * 0.05 + 5.0));
          vec3 nB = texture2D(tN, uvB).xyz * 2.0 - 1.0;
          nB.xy = mat2(0.8, -0.6, 0.6, 0.8) * nB.xy;
          rAlb = mix(rAlb, texture2D(tD, uvB).rgb, sb);
          rArm = mix(rArm, texture2D(tA, uvB).rgb, sb);
          rNt = mix(rNt, nB, sb);
        }` : ''}
        // 图案
        float pAlt = 0.0, pPaint = 0.0, pSeam = 0.0, pPanel = -1.0, pPaintRough = 0.5;
        vec3 pPaintCol = vec3(1.0), pEmis = vec3(0.0);
        {
          float aa = max(fwidth(gP.x), fwidth(gP.y)) * 1.2;
          #define band(d, w) (1.0 - smoothstep((w) - aa, (w) + aa, (d)))
          ${pattern}
          #undef band
        }
        if (pAlt > 0.001) {
          vec2 uvC = gG / uAltScale;
          rAlb = mix(rAlb, texture2D(tD2, uvC).rgb * uAltTint, pAlt);
          rArm = mix(rArm, texture2D(tA2, uvC).rgb, pAlt);
          rNt = mix(rNt, texture2D(tN2, uvC).xyz * 2.0 - 1.0, pAlt);
        }
        if (pPanel >= 0.0) {
          rAlb *= 0.8 + 0.4 * pPanel;
          rArm.g *= 0.85 + 0.3 * fract(pPanel * 7.13);
        }
        // 大尺度明暗，打散重复感
        rAlb *= 0.8 + 0.4 * rFbm(gP * 0.045 + 1.7);
        // 修补块：边缘一圈深色接缝
        float patchM = smoothstep(0.35, 0.6, gM.b);
        ${o.patchDark
          ? 'rAlb = mix(rAlb, rAlb * vec3(0.55, 0.56, 0.6), patchM); rArm.g = mix(rArm.g, rArm.g * 0.8, patchM);'
          : 'rAlb = mix(rAlb, rAlb * vec3(1.12, 1.08, 1.0), patchM);'}
        ${o.patchDark ? 'pSeam = max(pSeam, (smoothstep(0.2, 0.38, gM.b) - smoothstep(0.38, 0.55, gM.b)) * 0.45);' : ''}
        // 污垢：墙脚、障碍物周围、车道轮迹、零散污渍
        float grime = clamp(gM.r * 1.15 + (rFbm(gP * 0.6) - 0.5) * 0.35 * gM.r, 0.0, 1.0);
        rAlb *= mix(vec3(1.0), vec3(0.42, 0.38, 0.35), grime);
        // 油漆（磨损：高频噪声擦掉一部分，污垢处也更淡）
        float pWear = smoothstep(0.4, 0.8, rFbm(gP * 2.3 + 9.0));
        pPaint *= (1.0 - pWear * 0.75) * (1.0 - grime * 0.6);
        rAlb = mix(rAlb, pPaintCol * (0.85 + 0.3 * rNoise(gP * 4.0)), pPaint);
        rAlb *= 1.0 - pSeam * 0.75;
        diffuseColor.rgb *= rAlb;
        // 积水：遮罩 + 噪声边缘；外圈是一圈深色湿痕
        float wn = rFbm(gP * 0.35 + 2.0);
        float wv = gM.g + (wn - 0.5) * 0.45;
        float rWet = smoothstep(0.42, 0.52, wv);
        float damp = smoothstep(0.18, 0.42, wv);
        diffuseColor.rgb *= mix(1.0, 0.8, damp) * mix(1.0, 0.72, rWet);
        float rRough = rArm.g;
        rRough = mix(rRough, pPaintRough, pPaint);
        rRough = mix(rRough, min(1.0, rRough + 0.15), grime);
        rRough = mix(rRough, rRough * 0.55, damp);
        rRough = mix(rRough, 0.04, rWet);
        rNt.xy *= uNScale * (1.0 - rWet) * (1.0 - pPaint * 0.6);
        ${o.rain ? /* glsl */ `
        if (rWet > 0.01) {
          // 雨滴涟漪：每格一个随机相位的扩散圆环
          vec2 rc = gP * 2.2;
          vec2 ci = floor(rc), cf = fract(rc) - 0.5;
          float ph = fract(uTime * 0.9 + rHash(ci) * 7.0);
          vec2 off = (vec2(rHash(ci + 1.3), rHash(ci + 4.1)) - 0.5) * 0.5;
          vec2 dv = cf - off;
          float rd = length(dv);
          float wave = sin((rd - ph * 0.5) * 50.0) * smoothstep(0.08, 0.0, abs(rd - ph * 0.5)) * (1.0 - ph);
          rNt.xy += normalize(dv + 1e-4) * wave * 0.35 * rWet;
        }` : ''}
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        float roughnessFactor = roughness * rRough;`)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `
        float metalnessFactor = metalness * rArm.b * (1.0 - rWet) * (1.0 - pPaint);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 rNw = normalize(vec3(1., 0., 0.) * rNt.x + vec3(0., 0., -1.) * rNt.y + vec3(0., 1., 0.) * max(rNt.z, 0.2));
        normal = normalize((viewMatrix * vec4(rNw, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += pEmis;`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        float rAo = rArm.r * (1.0 - pSeam * 0.6) * (1.0 - grime * 0.35);
        reflectedLight.indirectDiffuse *= rAo;
        reflectedLight.directDiffuse *= 1.0 - pSeam * 0.5;
        reflectedLight.indirectSpecular *= mix(rAo, 0.45, rWet);
        // 积水反射去色压暗：俯视时反射的是天空，太亮会像一摊白漆
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(dot(reflectedLight.indirectSpecular, vec3(0.3, 0.5, 0.2))) * vec3(0.75, 0.8, 0.95), rWet * 0.85);`)
  }
  m.customProgramCacheKey = () => `gpbr-${o.pattern ?? 0}${o.stochastic ? 1 : 0}${o.rain ? 1 : 0}${o.patchDark ? 1 : 0}${(o.pylons ?? []).length}`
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
