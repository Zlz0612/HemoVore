// 修仙版的天气：雨（藏锋坊）和灵屑（天枢台）。都在顶点着色器里循环，CPU 每帧只更新一个中心点。
// 灵屑用淡金和月白，不用原版灰烬的橙红，免得和危险预警混在一起。
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { inMenu, world } from '../../game/world'
import { mulberry32 } from '../layout'
import { shared } from '../materials'

const BOX = new THREE.Vector3(70, 34, 70)
const WRAP = 'p.xz = mod(p.xz - uCenter.xz + uBox.xz * 0.5, uBox.xz) + uCenter.xz - uBox.xz * 0.5;'
const uniforms = () => ({ uTime: shared.time, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX } })
const follow = (m: THREE.ShaderMaterial) => { const p = inMenu() ? { x: 0, z: 0 } : world.player; m.uniforms.uCenter.value.set(p.x, 0, p.z) }

function Rain() {
  const N = 1700, S = 260
  const { streaks, drops, splash, rings } = useMemo(() => {
    const rnd = mulberry32(88)
    const pos = new Float32Array(N * 6), end = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) {
      const v = [rnd(), rnd(), rnd()]
      pos.set(v, i * 6); pos.set(v, i * 6 + 3); end[i * 2 + 1] = 1
    }
    const streaks = new THREE.BufferGeometry()
    streaks.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    streaks.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
    const drops = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: uniforms(),
      vertexShader: `attribute float aEnd; uniform float uTime; uniform vec3 uCenter, uBox; varying float vA;
        void main(){
          vec3 p = position * uBox;
          p.y = mod(p.y - uTime * 36.0 * (0.8 + position.x * 0.4), uBox.y);
          p.x += p.y * 0.1;
          ${WRAP}
          p += aEnd * vec3(0.13, 1.25, 0.03);
          vA = 0.2 + 0.8 * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.52, 0.66, 0.82) * 0.3 * vA, 1.0); }',
    })
    // 落地的水圈：每圈放完换一个地方
    const splash = new THREE.InstancedBufferGeometry()
    splash.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1], 3))
    splash.setIndex([0, 2, 1, 1, 2, 3])
    splash.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: S * 3 }, () => rnd()), 3))
    splash.instanceCount = S
    const rings = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: uniforms(),
      vertexShader: `attribute vec3 aSeed; uniform float uTime; uniform vec3 uCenter, uBox; varying vec2 vP; varying float vK;
        void main(){
          float t = uTime * (1.3 + aSeed.z) + aSeed.x * 7.0, n = floor(t);
          vK = fract(t); vP = position.xz;
          vec3 p = vec3(fract(aSeed.x + n * 0.618), 0.0, fract(aSeed.y + n * 0.755)) * uBox;
          ${WRAP}
          p.y = 0.035; p.xz += position.xz * (0.05 + 0.2 * vK);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying float vK; void main(){
          float r = length(vP), a = smoothstep(0.6, 0.82, r) * (1.0 - smoothstep(0.86, 1.0, r)) * (1.0 - vK);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.34, 0.46, 0.6) * a * 0.34, 1.0); }`,
    })
    return { streaks, drops, splash, rings }
  }, [])
  useFrame(() => { follow(drops); follow(rings) })
  return (
    <>
      <lineSegments geometry={streaks} material={drops} frustumCulled={false} renderOrder={9} />
      <mesh geometry={splash} material={rings} frustumCulled={false} renderOrder={1} />
    </>
  )
}

function Dust() {
  const N = 420
  const { geo, mat } = useMemo(() => {
    const rnd = mulberry32(89)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: N * 3 }, () => rnd()), 3))
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: uniforms(),
      vertexShader: `uniform float uTime; uniform vec3 uCenter, uBox; varying float vK; varying float vC;
        void main(){
          vec3 p = position * uBox; float s = position.x * 31.0 + position.z * 17.0;
          p.y = mod(p.y + uTime * (0.7 + position.z * 1.1), uBox.y);
          p.x += sin(uTime * 0.5 + s) * 1.8 + uTime * 0.9; p.z += cos(uTime * 0.4 + s * 1.3) * 1.8;
          ${WRAP}
          vK = (0.4 + 0.6 * sin(uTime * 2.0 + s)) * smoothstep(0.0, 1.5, p.y);
          vC = position.y;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.6 + position.y * 2.4) * (60.0 / -mv.z);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vK; varying float vC; void main(){
          float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0 || vK <= 0.0) discard;
          gl_FragColor = vec4(mix(vec3(0.85, 0.72, 0.38), vec3(0.7, 0.76, 0.72), vC) * exp(-r * r * 4.0) * vK * 0.9, 1.0); }`,
    })
    return { geo, mat }
  }, [])
  useFrame(() => follow(mat))
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={9} />
}

export default function Weather({ kind }: { kind: 'none' | 'rain' | 'ash' }) {
  return kind === 'rain' ? <Rain /> : kind === 'ash' ? <Dust /> : null
}
