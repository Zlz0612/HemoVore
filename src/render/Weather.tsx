// 关卡天气：雨（军管街区）/ 灰烬（净化中枢）。全部在顶点着色器里随时间循环，CPU 每帧只更新一个中心点。
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world, inMenu } from '../game/world'
import { shared } from './materials'

const BOX = new THREE.Vector3(70, 34, 70)

function Rain() {
  const N = 2200
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pos = new Float32Array(N * 2 * 3)
    const end = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random()
      for (let k = 0; k < 2; k++) { pos.set([x, y, z], (i * 2 + k) * 3); end[i * 2 + k] = k }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.time, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX } },
      vertexShader: /* glsl */ `
        attribute float aEnd; uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; varying float vA;
        void main(){
          vec3 p = position * uBox;
          p.y = mod(p.y - uTime * 38.0 * (0.8 + position.x * 0.4), uBox.y);
          p.x = mod(p.x - uCenter.x + uBox.x * 0.5, uBox.x) + uCenter.x - uBox.x * 0.5;
          p.z = mod(p.z - uCenter.z + uBox.z * 0.5, uBox.z) + uCenter.z - uBox.z * 0.5;
          p += aEnd * vec3(0.12, 1.1, 0.06);
          vA = 0.25 + 0.75 * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `varying float vA; void main(){ gl_FragColor = vec4(vec3(0.55, 0.65, 0.8) * 0.35 * vA, 1.0); }`,
    })
    return { geo: g, mat: m }
  }, [])
  useFrame(() => { const p = inMenu() ? { x: 0, z: 0 } : world.player; mat.uniforms.uCenter.value.set(p.x, 0, p.z) })
  return <lineSegments geometry={geo} material={mat} frustumCulled={false} renderOrder={9} />
}

function Ash() {
  const N = 900
  const { geo, mat } = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pos = new Float32Array(N * 3)
    for (let i = 0; i < N * 3; i++) pos[i] = Math.random()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.time, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX } },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; varying float vK;
        void main(){
          vec3 p = position * uBox;
          float s = position.x * 31.0 + position.z * 17.0;
          p.y = mod(p.y + uTime * (1.2 + position.z * 1.6), uBox.y);
          p.x += sin(uTime * 0.6 + s) * 2.0;
          p.z += cos(uTime * 0.5 + s * 1.3) * 2.0;
          p.x = mod(p.x - uCenter.x + uBox.x * 0.5, uBox.x) + uCenter.x - uBox.x * 0.5;
          p.z = mod(p.z - uCenter.z + uBox.z * 0.5, uBox.z) + uCenter.z - uBox.z * 0.5;
          vK = 0.5 + 0.5 * sin(uTime * 3.0 + s);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = (2.0 + position.y * 3.0) * (60.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `varying float vK; void main(){
          float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard;
          gl_FragColor = vec4(vec3(3.0, 0.7, 0.25) * (1.0 - r * 2.0) * (0.25 + vK * 0.5), 1.0); }`,
    })
    return { geo: g, mat: m }
  }, [])
  useFrame(() => { const p = inMenu() ? { x: 0, z: 0 } : world.player; mat.uniforms.uCenter.value.set(p.x, 0, p.z) })
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={9} />
}

export function Weather({ kind }: { kind: 'none' | 'rain' | 'ash' }) {
  if (kind === 'rain') return <Rain />
  if (kind === 'ash') return <Ash />
  return null
}
