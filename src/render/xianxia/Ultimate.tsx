// 大招「噬灵」：地刺从脚下一圈圈向外破土，停一会儿再缩回地里。
// 伤害和范围在 world.ts 里放出的那一刻就结算完了，这里只按 fx.ts 的 ult 画外形；刺的外沿和伤害半径对齐。
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { isWalkable, pointInObstacle } from '../../game/arena'
import { ult } from '../../game/fx'
import { TAU, distToSegment, rand } from '../../game/math'
import { world } from '../../game/world'
import { build, cone, makeCloth, send, tube, type Part } from './kit'
import { facet } from './weapons'

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion()
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

const RISE = 0.1, HOLD = 0.6, SINK = 0.35
/** 破土往外推的速度（米/秒） */
const SPREAD = 42
const KINDS = 3, MAX = 70 // 每种形状最多几根；体型最大时一共约 130 根

// ───────── 几何体：高 1 米左右，根部在原点 ─────────
/** 一根刺：暗石的根、青碧的刺身、发亮的尖 */
function thorn(x: number, z: number, h: number, r: number, tiltX: number, tiltZ: number, sides: number): Part[] {
  const place = (g: THREE.BufferGeometry, y: number) => facet(g.translate(0, y, 0).rotateX(tiltX).rotateZ(tiltZ).translate(x, 0, z))
  const a = h * 0.42, b = h * 0.4, c = h * 0.3 // 根、身、尖，略有重叠
  return [
    { g: place(tube(r * 0.68, r, a, sides, true), a / 2), color: '#16262c' },
    { g: place(tube(r * 0.32, r * 0.68, b, sides, true), a + b / 2), color: '#0f6e60', glow: 0.55 },
    { g: place(cone(r * 0.32, c, sides), a + b + c / 2), color: '#6ff0d4', glow: 1.7 },
  ]
}
const shapes = () => [
  build([...thorn(0, 0, 1, 0.2, 0, 0, 5), ...thorn(0.2, 0.08, 0.5, 0.11, 0.1, -0.42, 4), ...thorn(-0.17, 0.1, 0.4, 0.1, 0.35, 0.35, 4)]),
  build([...thorn(0, 0, 0.95, 0.17, 0.08, 0.1, 4), ...thorn(0.14, -0.12, 0.66, 0.13, -0.24, -0.2, 5)]),
  build([...thorn(0, 0, 0.9, 0.22, 0, -0.06, 6), ...thorn(-0.2, -0.06, 0.55, 0.12, -0.12, 0.4, 4), ...thorn(0.1, 0.2, 0.42, 0.1, 0.45, -0.12, 4)]),
]

/** 这个点是否在红圈或冲锋线里。预警要一眼看得见，里面的刺压矮 */
function inDanger(x: number, z: number) {
  for (const h of world.hazards) if (h.active && Math.hypot(x - h.x, z - h.z) < h.r + 0.5) return true
  for (const l of world.lines) if (l.active && distToSegment(x, z, l.x, l.z, l.x + Math.sin(l.yaw) * l.len, l.z + Math.cos(l.yaw) * l.len) < l.width + 0.5) return true
  return false
}

/** 地面的裂痕：从圆心向外裂开的折线，跟着地刺往外走，收刺时熄灭 */
function makeCracks() {
  const u = { uFront: { value: 0 }, uFade: { value: 0 }, uR: { value: 1 }, uSeed: { value: 0 } }
  const m = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vP; uniform float uR;
      void main(){ vP = position.xz * uR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; uniform float uFront, uFade, uR, uSeed;
      float h1(float n){ return fract(sin(n * 91.7 + uSeed) * 4375.5); }
      float bend(float r, float id){ float i = floor(r), f = fract(r); return mix(h1(i + id * 17.0), h1(i + 1.0 + id * 17.0), f) - 0.5; }
      float crack(float n, float off, float from){
        float r = length(vP), a = atan(vP.y, vP.x) / 6.2831853 * n + off;
        float id = mod(floor(a), n);
        float d = abs(fract(a) - 0.5 + bend(r * 0.9, id) * 0.55) / n * 6.2831853 * r;
        float w = 0.1 * (1.0 - r / uR) + 0.025;
        return (1.0 - smoothstep(w * 0.4, w, d)) * step(from, r);
      }
      void main(){
        float r = length(vP);
        if (r > uR || r > uFront) discard;
        float k = max(crack(11.0, 0.0, 0.5), crack(17.0, 0.37, uR * 0.4));
        float hot = 1.0 - smoothstep(0.0, 3.5, uFront - r);
        gl_FragColor = vec4(vec3(0.12, 1.25, 0.95) * k * (0.7 + hot * 1.6) * uFade * (1.0 - smoothstep(uR * 0.8, uR, r)), 1.0);
      }`,
  })
  return { m, u }
}

export default function Ultimate() {
  const refs = [useRef<THREE.InstancedMesh>(null!), useRef<THREE.InstancedMesh>(null!), useRef<THREE.InstancedMesh>(null!)]
  const ground = useRef<THREE.Mesh>(null!)
  const st = useRef({ id: 0, warm: 0, n: 0 })
  const R = useMemo(() => ({
    geo: shapes(),
    mat: makeCloth({ roughness: 0.38, metalness: 0.1, rim: [0.08, 0.3, 0.26], rimPower: 2.6, ambient: 0.2 }).m,
    cracks: makeCracks(),
    disc: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    // 每根刺 8 个数：x、z、朝外的方向 cos / sin、外倾角、自转、高、破土时刻
    data: new Float32Array(KINDS * MAX * 8),
  }), [])

  /** 排一圈圈的刺：里圈矮，不挡主角；往外越来越高，最外一圈收低 */
  const layout = () => {
    const d = R.data
    const gap = Math.pow(ult.size, 0.45) // 体型大时刺也粗，间距跟着放大，缝里才看得见敌人
    let n = 0
    // 圈距凑成整数圈，最外一圈正好贴着伤害半径
    const r0 = 1 + gap, r1 = ult.r - 0.6, rings = Math.max(1, Math.round((r1 - r0) / (1.45 * gap)))
    for (let j = 0; j <= rings; j++) {
      const r = r0 + ((r1 - r0) * j) / rings
      const k = r / ult.r
      const tall = (k < 0.7 ? 1.1 + k * 2.6 : 2.9 - (k - 0.7) * 3) * Math.sqrt(ult.size)
      const cnt = Math.floor((r * TAU) / ((1.35 + k * 0.45) * gap)), off = rand(0, TAU)
      for (let i = 0; i < cnt && n < KINDS * MAX; i++) {
        const a = off + ((i + rand(-0.28, 0.28)) / cnt) * TAU, rr = Math.min(ult.r - 0.3, r + rand(-0.45, 0.45))
        const x = ult.x + Math.cos(a) * rr, z = ult.z + Math.sin(a) * rr
        if (!isWalkable(x, z) || pointInObstacle(x, z)) continue
        d.set([x, z, Math.cos(a), Math.sin(a), rand(0.12, 0.42), rand(0, TAU), tall * rand(0.65, 1.25), rr / SPREAD + rand(0, 0.03)], n++ * 8)
      }
    }
    st.current.n = n
  }

  useFrame(() => {
    const s = st.current, d = R.data, warm = s.warm < 3
    if (ult.active && ult.id !== s.id) { s.id = ult.id; layout(); R.cracks.u.uSeed.value = rand(0, 10) }
    const c = [0, 0, 0]
    if (ult.active) {
      for (let i = 0; i < s.n; i++) {
        const o = i * 8, t = ult.t - d[o + 7]
        if (t <= 0 || t >= RISE + HOLD + SINK) continue
        // 冲出时略微过头再落回，收回时加速沉下去
        const up = clamp01(t / RISE), down = clamp01((t - RISE - HOLD) / SINK)
        const k = (1 - (1 - up) ** 3) * (1 + 0.16 * Math.sin(clamp01((t - RISE * 0.5) / 0.16) * Math.PI)) * (1 - down * down)
        const w = 0.75 + d[o + 6] * 0.42, h = d[o + 6] * (inDanger(d[o], d[o + 1]) ? 0.18 : 1)
        _q.setFromAxisAngle(_a.set(d[o + 3], 0, -d[o + 2]), d[o + 4]).multiply(_q2.setFromAxisAngle(UP, d[o + 5]))
        _m.compose(_p.set(d[o], -0.06 - (1 - k) * 0.2, d[o + 1]), _q, _s.set(w * (0.6 + 0.4 * k), h * k + 0.001, w * (0.6 + 0.4 * k)))
        const kind = i % KINDS
        refs[kind].current.setMatrixAt(c[kind]++, _m)
      }
    }
    for (let i = 0; i < KINDS; i++) send(refs[i].current, c[i], warm)
    const g = ground.current, u = R.cracks.u
    g.visible = warm || ult.active
    if (ult.active) {
      g.position.set(ult.x, 0.05, ult.z); g.scale.set(ult.r, 1, ult.r)
      u.uR.value = ult.r; u.uFront.value = ult.t * SPREAD
      u.uFade.value = 1 - clamp01((ult.t - HOLD) / 0.6)
    } else u.uFade.value = 0
    s.warm++
  }, -1)

  return (
    <>
      <mesh ref={ground} geometry={R.disc} material={R.cracks.m} frustumCulled={false} renderOrder={3} />
      {refs.map((r, i) => <instancedMesh key={i} ref={r} args={[R.geo[i], R.mat, MAX]} frustumCulled={false} castShadow />)}
    </>
  )
}
