import * as THREE from 'three'
import { THEME } from '../theme'

const C = THEME.colors
const v3 = (c: readonly [number, number, number]) => new THREE.Vector3(...c)

export const shared = {
  time: { value: 0 },
  fxTime: { value: 0 }, // 与 fxClock 同步（血迹生长/干涸）
  camPos: { value: new THREE.Vector3() },
  /** 镜头关注点（玩家）xyz + 镂空半径 w（w=0 关闭） */
  focus: { value: new THREE.Vector4() },
}

/**
 * 遮挡镂空：挡在镜头与玩家之间的建筑，按以镜头为顶点的圆锥挖空（屏幕上是围绕玩家的一个圆），
 * 边缘做抖动过渡。用于楼体与贴在楼面上的招牌，视角拉高也不会被楼挡住。
 */
export function applyCutaway<M extends THREE.Material>(m: M): M {
  const prev = m.onBeforeCompile.bind(m)
  const prevKey = m.customProgramCacheKey.bind(m)
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r)
    sh.uniforms.uCutCam = shared.camPos
    sh.uniforms.uCutFocus = shared.focus
    sh.vertexShader = 'varying vec3 vCutW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 cutP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cutP = instanceMatrix * cutP;
        #endif
        vCutW = (modelMatrix * cutP).xyz;
      }`)
    sh.fragmentShader = 'varying vec3 vCutW;\nuniform vec3 uCutCam;\nuniform vec4 uCutFocus;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (uCutFocus.w > 0.0) {
        vec3 cutA = uCutFocus.xyz - uCutCam;
        float cutD = length(cutA);
        vec3 cutDir = cutA / cutD;
        vec3 cutV = vCutW - uCutCam;
        float cutT = dot(cutV, cutDir);
        // 只挖玩家身前（靠镜头一侧）的部分；玩家身后的墙保留
        if (cutT < cutD - 1.5) {
          float cutR = uCutFocus.w * cutT / cutD;
          float cutPerp = length(cutV - cutDir * cutT);
          vec2 cutG = floor(gl_FragCoord.xy);
          float cutN = fract(52.9829189 * fract(dot(cutG, vec2(0.06711056, 0.00583715))));
          if (cutPerp < cutR * (0.72 + 0.28 * cutN)) discard;
        }
      }`)
  }
  m.customProgramCacheKey = () => prevKey() + '|cut'
  return m
}

const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; for(int i=0;i<4;i++){ v += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return v; }
`

// ───────── 液态材质（武器、飞矛、地刺）：Standard + 流动发光脉络，颜色来自主题 ─────────
export function makeBloodLiquid(emissiveBoost = 1) {
  const m = new THREE.MeshStandardMaterial({ color: C.liquid.base, roughness: 0.12, metalness: 0.35, emissive: C.liquid.emissive, emissiveIntensity: 1 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time
    sh.uniforms.uBoost = { value: emissiveBoost }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjPos;\nuniform float uTime;\nuniform float uBoost;\n${NOISE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 fp = vObjPos.xy * 3.0 + vec2(vObjPos.z * 2.0, -uTime * 1.6);
        float veins = fbm(fp);
        veins = smoothstep(0.52, 0.72, veins) + 0.15 * smoothstep(0.3, 0.9, fbm(fp * 2.3 + 4.0));
        totalEmissiveRadiance *= veins * 1.6 * uBoost;`)
  }
  return m
}

// ───────── 地面血迹：程序化形状 + 湿润高光 + 随时间干涸 ─────────
/** stylized = true：风格化画面，颜色来自主题；false：写实版的干血配色 */
export function makeDecalMaterial(stylized = false) {
  const m = makeDecalBase()
  if (stylized) m.defines = { STYLIZED: '' }
  // UniformsUtils.merge 会克隆值，这里重新挂上共享引用
  m.uniforms.uTime = shared.fxTime
  m.uniforms.uCamPos = shared.camPos
  return m
}
function makeDecalBase() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uLightDir: { value: new THREE.Vector3(-0.4, 1, 0.35).normalize() },
      uEdge: { value: v3(C.decal.edge) }, uCore: { value: v3(C.decal.core) }, uDry: { value: v3(C.decal.dry) },
      uSheen: { value: v3(C.decal.sheen) }, uGlow: { value: v3(C.decal.glow) },
    }]),
    vertexShader: /* glsl */ `
      attribute float aBirth; attribute float aSeed; attribute float aAlpha;
      varying vec2 vUv; varying float vBirth; varying float vSeed; varying float vAlpha; varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main(){
        vUv = uv; vBirth = aBirth; vSeed = aSeed; vAlpha = aAlpha;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uCamPos; uniform vec3 uLightDir;
      uniform vec3 uEdge, uCore, uDry, uSheen, uGlow;
      varying vec2 vUv; varying float vBirth; varying float vSeed; varying float vAlpha; varying vec3 vWorld;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        if (vAlpha < 0.01) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float age = uTime - vBirth;
        float grow = mix(0.45, 1.0, 1.0 - exp(-age * 5.0));
        // 被吸干：1.4s 后收缩并淡出
        float drain = smoothstep(1.4, 2.5, age);
        grow *= 1.0 - drain * 0.75;
        float r = length(p);
        float a = atan(p.y, p.x);
        vec2 dn = vec2(cos(a), sin(a));
        float edge = 0.40 + 0.34 * fbm(dn * 1.5 + vSeed);
        float warp = fbm(p * 3.2 + vSeed * 1.7) - 0.5;
        float field = edge * grow - r + warp * 0.14;
        // 卫星血点
        for (int i = 0; i < 6; i++){
          float fi = float(i);
          float h1 = hash12(vec2(vSeed, fi)), h2 = hash12(vec2(fi, vSeed + 3.1));
          vec2 c = vec2(cos(h1 * 6.283), sin(h1 * 6.283)) * (0.55 + 0.38 * h2) * grow;
          float rad = (0.015 + 0.045 * hash12(vec2(fi * 1.7, vSeed))) * grow;
          field = max(field, rad - length(p - c));
        }
        if (field < -0.01) discard;
        float mask = smoothstep(-0.01, 0.015, field);
        float h = smoothstep(0.0, 0.32, field);
        float dry = clamp(age / 50.0, 0.0, 1.0);
        // 颜色：边缘薄 → 鲜红，中心厚 → 暗紫红
        #ifdef STYLIZED
        vec3 col = mix(uEdge, uCore, h);
        col = mix(col, uDry, dry * 0.75);
        vec3 sheen = uSheen;
        #else
        vec3 col = mix(vec3(0.16, 0.006, 0.006), vec3(0.03, 0.001, 0.002), h);
        col = mix(col, vec3(0.05, 0.016, 0.008), dry * 0.85);
        vec3 sheen = vec3(0.05, 0.012, 0.02);
        #endif
        // 伪法线（屏幕空间导数），用于湿润高光
        float hh = h * 0.5 + (fbm(p * 7.0 + vSeed) - 0.5) * 0.06 * h;
        vec3 N = normalize(vec3(-dFdx(hh) * 7.0, 1.0, dFdy(hh) * 7.0));
        vec3 V = normalize(uCamPos - vWorld);
        vec3 L = normalize(uLightDir);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 220.0) * 0.35 * h * (1.0 - dry * 0.9);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        col += spec * vec3(1.0, 0.8, 0.76) + fres * sheen * (1.0 - dry);
        // 边缘一圈略深（表面张力形成的边）
        col *= mix(0.7, 1.0, smoothstep(0.0, 0.04, field));
        #if defined(STYLIZED) && ${C.decal.glow.some((v) => v > 0) ? 1 : 0}
        // 发光残痕：沿边缘和内部纹路发亮，刚落地最亮，随后变暗
        float lit = smoothstep(0.0, 0.05, field) * exp(-field * 9.0) + 0.7 * smoothstep(0.45, 0.8, fbm(p * 5.0 + vSeed)) * h;
        col += uGlow * lit * (0.45 + 1.4 * exp(-age * 2.2));
        #endif
        gl_FragColor = vec4(col, mask * vAlpha * (0.82 + 0.18 * h) * (1.0 - drain));
        #include <fog_fragment>
      }`,
  })
}

// ───────── 点精灵：血雾（普通混合） / 火花辉光（加色） ─────────
export function makePointsMaterial(additive: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
      varying float vAlpha; varying vec3 vColor;
      uniform float uScale;
      void main(){
        vAlpha = aAlpha; vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: additive
      ? /* glsl */ `varying float vAlpha; varying vec3 vColor;
        void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if (d > 1.0) discard;
          float k = exp(-d * 4.0); gl_FragColor = vec4(vColor * k * vAlpha, 1.0); }`
      : /* glsl */ `varying float vAlpha; varying vec3 vColor;
        void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c); if (d > 1.0) discard;
          float k = (1.0 - d); k *= k; gl_FragColor = vec4(vColor, k * vAlpha); }`,
  })
}

// ───────── 刀光弧 ─────────
export function makeSlashMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSlash; // arc, prog, dir, width
      attribute vec3 aColor;
      varying vec2 vP; varying vec4 vS; varying vec3 vC;
      void main(){ vP = position.xz; vS = aSlash; vC = aColor;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; varying vec4 vS; varying vec3 vC;
      void main(){
        float arc = vS.x, prog = vS.y, dir = vS.z, width = vS.w;
        float r = length(vP);
        if (r > 1.0 || r < 1.0 - width) discard;
        float ang = atan(vP.x, vP.y) * dir;
        float sweep = clamp(prog * 2.2, 0.0, 1.0);
        sweep = 1.0 - (1.0 - sweep) * (1.0 - sweep);
        float head = -arc * 0.5 + arc * sweep;
        float behind = head - ang;
        if (behind < 0.0 || ang < -arc * 0.5 - 0.01) discard;
        float trail = exp(-behind * 2.2 / max(arc, 0.5) * 3.0);
        float band = (r - (1.0 - width)) / width;
        float core = pow(band, 3.0) * 1.2 + 0.25 * band;
        float fade = 1.0 - smoothstep(0.35, 1.0, prog);
        float a = trail * core * fade;
        gl_FragColor = vec4(vC * a, 1.0);
      }`,
  })
}

// ───────── 冲击波圆环 ─────────
export function makeRingMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 aRing; // band, alpha, kind, _
      attribute vec3 aColor;
      varying vec2 vP; varying vec4 vR; varying vec3 vC;
      void main(){ vP = position.xz; vR = aRing; vC = aColor;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; varying vec4 vR; varying vec3 vC;
      void main(){
        float r = length(vP);
        if (r > 1.0) discard;
        float band = max(vR.x, 0.01);
        float d = (1.0 - r) / band;
        float a = exp(-d * 3.0) * smoothstep(1.0, 0.985, r);
        a += exp(-d * 1.2) * 0.04 * vR.z;
        gl_FragColor = vec4(vC * a * vR.y * 0.7, 1.0);
      }`,
  })
}

/**
 * 地面预警的混合方式。颜色所有主题一样；dangerShade > 0 时先压暗底下的画面再叠加，
 * 这样预警不会被铺满地面的特效冲淡成别的颜色。0 = 纯加色（原版）。
 */
const danger = C.dangerShade > 0
  ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const
  : { blending: THREE.AdditiveBlending } as const
/** 预警的绘制次序：压暗时要画在灵力特效之后 */
export const DANGER_ORDER = C.dangerShade > 0 ? 8 : 3
/** 直线预警的压暗在末端跟着淡出 */
const FADE = C.dangerShade > 0 ? ' * (1.0 - smoothstep(0.85, 1.0, vUv.y))' : ''
const DANGER_ALPHA = C.dangerShade > 0 ? C.dangerShade.toFixed(2) : '1.0'

// ───────── 地面警示：圆形 ─────────
export function makeTelegraphMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, ...danger, toneMapped: false,
    uniforms: { uTime: shared.time },
    vertexShader: /* glsl */ `
      attribute vec2 aTel; // prog, colorKind
      varying vec2 vP; varying vec2 vT;
      void main(){ vP = position.xz; vT = aTel;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vP; varying vec2 vT;
      void main(){
        float r = length(vP);
        if (r > 1.0) discard;
        vec3 col = vT.y > 0.5 ? vec3(2.4, 0.55, 0.05) : vec3(2.6, 0.08, 0.04);
        float rim = smoothstep(0.9, 0.97, r) * smoothstep(1.0, 0.98, r);
        float fill = step(r, vT.x) * 0.22 + smoothstep(vT.x - 0.04, vT.x, r) * step(r, vT.x) * 0.8;
        float stripes = 0.05 * step(0.5, fract((vP.x + vP.y) * 4.0 - uTime * 2.0));
        float pulse = 0.75 + 0.25 * sin(uTime * 18.0);
        gl_FragColor = vec4(col * (rim * pulse + fill + stripes), ${DANGER_ALPHA});
      }`,
  })
}

// ───────── 地面警示：直线（冲锋 / 激光 / 瞄准） ─────────
export function makeLineMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, ...danger, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute float aProg;
      varying vec2 vUv; varying float vProg;
      void main(){ vUv = uv; vProg = aProg;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vProg;
      void main(){
        float edge = abs(vUv.x - 0.5) * 2.0;
        float e = smoothstep(0.75, 1.0, edge) * 0.9;
        float fill = step(vUv.y, vProg) * 0.35;
        float a = (e + fill + 0.08) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
        gl_FragColor = vec4(vec3(2.6, 0.12, 0.05) * a, ${DANGER_ALPHA}${FADE});
      }`,
  })
}

// ───────── 圆形软阴影 ─────────
export function makeBlobMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - r * r) * 0.55); }`,
  })
}

// ───────── 建筑：程序化窗户发光 ─────────
export function makeBuildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#15161c', roughness: 0.85, metalness: 0.1 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; varying float vSeed;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wpp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vWPos = wpp.xyz;
        vWNrm = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; varying float vSeed; uniform float uTime;\n${NOISE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vWNrm.y) < 0.5) {
          vec2 g = abs(vWNrm.x) > 0.5 ? vec2(vWPos.z, vWPos.y) : vec2(vWPos.x, vWPos.y);
          vec2 cell = floor(g / vec2(2.6, 3.4));
          vec2 f = fract(g / vec2(2.6, 3.4));
          float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.25, f.y) * step(f.y, 0.78);
          float lit = step(0.62 + vSeed * 0.25, hash12(cell + vSeed * 91.0));
          float flick = 0.85 + 0.15 * sin(uTime * (2.0 + hash12(cell) * 6.0) + hash12(cell.yx) * 20.0);
          vec3 wc = mix(vec3(1.0, 0.62, 0.32), vec3(0.45, 0.7, 1.0), step(0.7, hash12(cell * 1.3 + 7.0)));
          float floorBand = step(3.0, vWPos.y);
          totalEmissiveRadiance += wc * win * lit * flick * floorBand * 1.6;
          diffuseColor.rgb *= 0.8 + 0.4 * hash12(cell * 0.37 + vSeed);
        }`)
  }
  return m
}
