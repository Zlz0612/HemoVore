// 远景和空气：夜空与月、三层山影、缭绕的薄雾、山门口的雾幕、落叶和灵气光点。
// 局内镜头朝下，几乎看不到山和天，这些只在标题页占画面；雾和光点的数量都很少。
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { ArenaDef } from '../../game/arena'
import { inMenu, world } from '../../game/world'
import { mulberry32 } from '../layout'
import { shared } from '../materials'
import { v3, type Look } from './looks'

const NOISE = /* glsl */ `
  float bh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y); }
  float bf(vec2 p){ return bn(p) * 0.5 + bn(p * 2.1 + 9.0) * 0.3 + bn(p * 4.3 + 3.0) * 0.2; }`
/** 后期关闭时直接画到屏幕，也要做色调映射和色彩空间转换 */
const OUT = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`

/** 月亮在正北偏西：标题镜头一打开就在左上方，随镜头转动从标题上方经过 */
const MOON_AZ = Math.PI + 0.34
const MOON = new THREE.Vector3(Math.sin(MOON_AZ), 0.29, Math.cos(MOON_AZ)).normalize()

/** 天边和山脚的雾色（look.sky.haze）各层共用，才能融在一起 */
function Sky({ look }: { look: Look }) {
  const { geo, mat } = useMemo(() => ({
    geo: new THREE.SphereGeometry(1, 32, 20),
    mat: new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uMoon: { value: MOON }, uTime: shared.time }, defines: { MODE: look.sky.mode },
      vertexShader: `varying vec3 vD; void main(){ vD = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`,
      fragmentShader: `varying vec3 vD; uniform vec3 uMoon; uniform float uTime; ${NOISE}
        void main(){
          vec3 d = normalize(vD);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(${v3(look.sky.haze)}, ${v3(look.sky.zenith)}, smoothstep(0.0, 0.55, h));
          #if MODE == 0
          float m = dot(d, uMoon), r = acos(clamp(m, -1.0, 1.0));
          col += vec3(0.20, 0.23, 0.20) * exp(-r * 7.0) + vec3(0.30, 0.31, 0.25) * exp(-r * 24.0);
          // 月面有淡淡的暗斑，亮度刚到辉光阈值
          vec2 q = vec2(dot(d, normalize(cross(uMoon, vec3(0, 1, 0)))), d.y - uMoon.y) * 34.0;
          col = mix(col, vec3(1.25, 1.18, 0.95) * (0.72 + 0.36 * bf(q * 1.6 + 4.0)), smoothstep(0.046, 0.043, r));
          // 横向的薄云
          float cl = smoothstep(0.52, 0.85, bf(d.xz * 2.6 / (0.22 + h) * vec2(0.6, 1.0) + 2.0)) * smoothstep(0.02, 0.15, h) * (1.0 - smoothstep(0.35, 0.6, h));
          col = mix(col, col * 0.7 + vec3(0.05, 0.07, 0.07) * (1.0 + 3.0 * exp(-r * 4.0)), cl * 0.6);
          vec2 sp = vec2(atan(d.x, d.z), d.y) * 60.0, st = floor(sp); // 疏星
          col += vec3(0.5, 0.6, 0.6) * step(0.985, bh(st)) * smoothstep(0.09, 0.02, length(fract(sp) - 0.5)) * smoothstep(0.15, 0.4, h) * bh(st + 3.0);
          #elif MODE == 1
          // 雨云压顶，没有月亮；远处偶尔有一团闷雷的光，约十几秒一次，不全屏闪
          float c1 = bf(d.xz * 1.5 / (0.25 + h) + uTime * 0.012), c2 = bf(d.xz * 3.4 / (0.25 + h) - uTime * 0.02 + 5.0);
          float cl = smoothstep(0.3, 0.8, c1 * 0.6 + c2 * 0.4);
          col = mix(col * 0.75, col * 1.25 + vec3(0.020, 0.030, 0.042), cl);
          float tk = uTime * 0.6, id = floor(tk), on = step(0.86, bh(vec2(id, 3.0))) * exp(-fract(tk) * 5.0) * smoothstep(0.0, 0.03, fract(tk));
          float az = bh(vec2(id, 9.0)) * 6.283;
          col += vec3(0.20, 0.28, 0.42) * on * (0.3 + 0.9 * cl) * exp(-4.0 * length(d - normalize(vec3(sin(az), 0.22, cos(az)))));
          #else
          // 天将亮：月亮原来的方位换成地平线下的日光，另一边还留着几颗星
          float m = dot(normalize(d.xz), normalize(uMoon.xz)), side = pow(0.5 + 0.5 * m, 3.0);
          col += vec3(0.62, 0.30, 0.10) * side * exp(-h * 5.5) + vec3(0.75, 0.52, 0.26) * pow(max(m, 0.0), 24.0) * exp(-h * 9.0);
          float cl = smoothstep(0.48, 0.8, bf(d.xz * 2.2 / (0.16 + h) * vec2(0.35, 1.0) + 2.0)) * smoothstep(0.02, 0.12, h) * (1.0 - smoothstep(0.4, 0.75, h));
          col = mix(col, vec3(0.34, 0.20, 0.22) + vec3(0.50, 0.27, 0.12) * side, cl * 0.55);
          vec2 sp = vec2(atan(d.x, d.z), d.y) * 60.0, st = floor(sp);
          col += vec3(0.6, 0.6, 0.55) * step(0.978, bh(st)) * smoothstep(0.09, 0.02, length(fract(sp) - 0.5)) * smoothstep(0.3, 0.6, h) * bh(st + 3.0);
          #endif
          gl_FragColor = vec4(col, 1.0); ${OUT} }`,
    }),
  }), [])
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />
}

/** 三层山影，一次绘制。每层由几十座陡峰取最高的轮廓，越远越淡 */
function Mountains({ look }: { look: Look }) {
  const { geo, mat } = useMemo(() => {
    const rnd = mulberry32(2024)
    const pos: number[] = [], info: number[] = [], idx: number[] = []
    const layers = [{ r: 150, base: 13, peak: 26, n: 26, w: 0.12 }, { r: 172, base: 20, peak: 46, n: 22, w: 0.13 }, { r: 200, base: 28, peak: 76, n: 15, w: 0.16 }]
    const SEG = 720, floor = look.outside === 'clouds' ? -24 : -2, M = look.mountains
    layers.forEach((l, k) => {
      const peaks = Array.from({ length: l.n }, (_, i) => ({ a: ((i + rnd() * 0.8) / l.n) * Math.PI * 2, h: l.peak * (0.35 + 0.65 * rnd()), w: l.w * (0.55 + rnd() * 0.9), p: 1.5 + rnd() * 1.5, skew: rnd() * 0.5 - 0.25 }))
      const jag = Array.from({ length: SEG }, () => rnd())
      const start = pos.length / 3
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2
        let h = 0
        for (const p of peaks) {
          let d = a - p.a; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2
          const u = Math.abs(d) / (p.w * (1 + Math.sign(d) * p.skew))
          if (u < 1) h = Math.max(h, p.h * Math.pow(1 - Math.pow(u, p.p), 1.15)) // 顶圆肩陡，像石峰而不是三角形
        }
        // 月亮那一侧的山压低，别把月亮挡住
        const dm = a - MOON_AZ
        h *= 1 - 0.62 * Math.exp(-dm * dm / 0.05)
        const j = i % SEG
        h += l.base * (0.75 + 0.25 * Math.sin(a * 7 + k * 2)) + (jag[j] * 0.6 + jag[(j >> 2) << 2] * 1.6) * (0.6 + h * 0.022)
        h = floor + 2 + h * M.height - (floor + 2) * 0.35
        const x = Math.sin(a) * l.r, z = Math.cos(a) * l.r
        pos.push(x, floor, z, x, h, z)
        info.push(k, 0, k, h)
        if (i < SEG) { const q = start + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2) }
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2))
    g.setIndex(idx)
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: 'attribute vec2 aInfo; varying vec3 vP; varying vec2 vI; void main(){ vP = position; vI = aInfo; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; varying vec2 vI; ${NOISE}
        void main(){
          float a = atan(vP.x, vP.z), k = floor(vI.x + 0.5);
          float cun = bf(vec2(a * 95.0 + vP.y * 0.06, vP.y * 0.055)); // 竖向皴纹
          vec3 rock = mix(${v3(M.near)}, ${v3(M.far)}, k * 0.5);
          rock *= 0.82 + 0.4 * cun;
          rock += vec3(0.010, 0.017, 0.015) * smoothstep(0.5, 0.8, cun) * max(0.0, dot(normalize(vP.xz), normalize(vec2(-0.35, -1.0))) * 0.5 + 0.5);
          float rise = 20.0 + k * 17.0, fogN = bf(vP.xz * 0.045 + vec2(k * 5.0, vP.y * 0.05));
          float mist = 1.0 - smoothstep(rise * 0.15, rise * (0.9 + fogN * 0.9), vP.y - ${(floor + 2).toFixed(1)});
          gl_FragColor = vec4(mix(rock, ${v3(look.sky.haze)}, clamp(mist * 0.94 + k * 0.05, 0.0, 1.0)), 1.0); ${OUT} }`,
    })
    return { geo: g, mat: m }
  }, [])
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={4} />
}

/** 殿宇和山之间的薄雾（两圈），加上每座山门口的雾幕：告诉玩家这里走不出去 */
function Mist({ A, look }: { A: ArenaDef; look: Look }) {
  const { geo, mat } = useMemo(() => {
    const pos: number[] = [], uv: number[] = [], amp: number[] = [], idx: number[] = []
    const quad = (x0: number, z0: number, x1: number, z1: number, h: number, u0: number, u1: number, k: number) => {
      const s = pos.length / 3
      pos.push(x0, 0, z0, x1, 0, z1, x0, h, z0, x1, h, z1); uv.push(u0, 0, u1, 0, u0, 1, u1, 1); amp.push(k, k, k, k)
      idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
    }
    if (look.outside === 'halls') for (const [r, h, k] of [[138, 34, 0.62], [98, 17, 0.34]]) for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, b = ((i + 1) / 48) * Math.PI * 2
      quad(Math.sin(a) * r, Math.cos(a) * r, Math.sin(b) * r, Math.cos(b) * r, h, (i / 48) * 26, ((i + 1) / 48) * 26, k)
    }
    for (const g of A.gates) for (const [off, h, k] of [[2.6, 4.6, 0.85], [6, 7, 0.7]]) {
      const x = g.x - g.dx * off, z = g.z - g.dz * off, w = 8.4, px = g.dz ? w : 0, pz = g.dx ? w : 0
      quad(x - px, z - pz, x + px, z + pz, h, off, off + 2.6, k)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('aAmp', new THREE.Float32BufferAttribute(amp, 1))
    g.setIndex(idx)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: shared.time },
      vertexShader: 'attribute float aAmp; varying vec2 vU; varying vec3 vP; varying float vK; void main(){ vU = uv; vP = position; vK = aAmp; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vU; varying vec3 vP; varying float vK; uniform float uTime; ${NOISE}
        void main(){
          float n = bf(vP.xz * 0.085 + vec2(uTime * 0.035 + vP.y * 0.05, vP.y * 0.09 - uTime * 0.02));
          float a = (1.0 - smoothstep(0.1, 0.45 + n * 0.75, vU.y)) * (0.55 + 0.6 * n) * vK;
          if (a < 0.004) discard;
          gl_FragColor = vec4(${v3(look.sky.haze)} * 1.12, a); ${OUT} }`,
    })
    return { geo: g, mat: m }
  }, [A])
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={3} />
}

const BOX = new THREE.Vector3(64, 15, 64)
/** 落叶：90 片，暗色小片，只在镜头附近循环。颜色压在地面亮度附近，不会和敌人、预警混淆 */
function Leaves({ look }: { look: Look }) {
  const { a, b, n: N } = look.leaves
  const { geo, mat } = useMemo(() => {
    const rnd = mulberry32(31)
    const g = new THREE.InstancedBufferGeometry()
    // 一片对折的叶子
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.17, 0.075, 0.025, 0, 0, 0, 0.17, -0.075, 0.025, 0], 3))
    g.setIndex([0, 2, 1, 0, 3, 2])
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: N * 4 }, () => rnd()), 4))
    g.instanceCount = N
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { uTime: shared.time, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX } },
      vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform vec3 uCenter, uBox; varying vec3 vC;
        void main(){
          vec3 c = aSeed.xyz * uBox; float s = aSeed.w * 40.0;
          c.y = mod(c.y - uTime * (0.55 + aSeed.w * 0.5), uBox.y);
          c.x += uTime * 0.7 + sin(uTime * 0.9 + s) * 1.3; c.z += cos(uTime * 0.7 + s * 1.7) * 1.1;
          c.xz = mod(c.xz - uCenter.xz + uBox.xz * 0.5, uBox.xz) + uCenter.xz - uBox.xz * 0.5;
          float a = uTime * (0.8 + aSeed.x) + s, b = sin(uTime * 1.7 + s) * 1.1;
          vec3 p = position;
          p.yz = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.yz; p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
          float edge = smoothstep(0.0, 1.5, c.y) * smoothstep(uBox.y, uBox.y - 3.0, c.y); // 落地前缩没
          vC = mix(${v3(a)}, ${v3(b)}, step(0.55, aSeed.y)) * (0.8 + 0.5 * aSeed.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(c + p * (0.8 + aSeed.w * 0.7) * edge, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); ${OUT} }`,
    })
    return { geo: g, mat: m }
  }, [])
  useFrame(() => { const p = inMenu() ? { x: 0, z: 0 } : world.player; mat.uniforms.uCenter.value.set(p.x, 0, p.z) })
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

/** 灵气光点：从地面缓缓升起，单颗很暗，低于辉光阈值 */
function Motes({ look }: { look: Look }) {
  const N = 110
  const { geo, mat } = useMemo(() => {
    const rnd = mulberry32(63)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: N * 3 }, () => rnd()), 3))
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.time, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX } },
      vertexShader: `uniform float uTime; uniform vec3 uCenter, uBox; varying float vK;
        void main(){
          vec3 p = position * uBox; float s = position.x * 31.0 + position.z * 17.0;
          p.y = mod(p.y + uTime * (0.25 + position.z * 0.4), uBox.y);
          p.x += sin(uTime * 0.4 + s) * 1.6; p.z += cos(uTime * 0.33 + s * 1.3) * 1.6;
          p.xz = mod(p.xz - uCenter.xz + uBox.xz * 0.5, uBox.xz) + uCenter.xz - uBox.xz * 0.5;
          vK = (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 1.3 + s), 2.0)) * smoothstep(0.0, 1.0, p.y) * smoothstep(uBox.y, uBox.y - 4.0, p.y);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.6 + position.y * 2.2) * (62.0 / -mv.z);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vK; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
        gl_FragColor = vec4(${v3(look.motes)} * exp(-r * r * 4.0) * vK * 0.8, 1.0); }`,
    })
    return { geo: g, mat: m }
  }, [])
  useFrame(() => { const p = inMenu() ? { x: 0, z: 0 } : world.player; mat.uniforms.uCenter.value.set(p.x, 0, p.z) })
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={3} />
}

export const CLOUD_Y = -15
/** 云海某一点的颜色。崖壁脚下也用它，两边才接得上 */
export const cloudGlsl = (look: Look) => /* glsl */ `${NOISE}
  vec3 cloudCol(vec2 xz, float time){
    vec2 q = xz * 0.03; float t = time * 0.03;
    float a = bf(q + vec2(t, 0.0)), b = bf(q * 2.4 + vec2(a * 1.6, -t * 1.3));
    float h = smoothstep(0.28, 0.78, a * 0.62 + b * 0.38);
    vec3 col = mix(vec3(0.115, 0.090, 0.150), vec3(0.50, 0.36, 0.36), h);
    col += vec3(0.16, 0.08, 0.03) * h * max(0.0, dot(normalize(xz), vec2(${MOON.x.toFixed(3)}, ${MOON.z.toFixed(3)})));
    return mix(col, ${v3(look.sky.haze)}, smoothstep(70.0, 200.0, length(xz))); }`
/** 云海：场地外面、比台面低 15 米的一整片云，慢慢流动 */
function CloudSea({ look }: { look: Look }) {
  const { geo, mat } = useMemo(() => ({
    geo: new THREE.CircleGeometry(205, 48).rotateX(-Math.PI / 2).translate(0, CLOUD_Y, 0),
    mat: new THREE.ShaderMaterial({
      uniforms: { uTime: shared.time },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; uniform float uTime; ${cloudGlsl(look)}
        void main(){ gl_FragColor = vec4(cloudCol(vP.xz, uTime), 1.0); ${OUT} }`,
    }),
  }), [look])
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={4} />
}

export function Backdrop({ A, look }: { A: ArenaDef; look: Look }) {
  return (
    <>
      <Sky look={look} /><Mountains look={look} /><Mist A={A} look={look} />
      {look.outside === 'clouds' && <CloudSea look={look} />}
      {look.leaves.n > 0 && <Leaves look={look} />}
      <Motes look={look} />
    </>
  )
}
