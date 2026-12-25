// 飞行物：右键灵剑、葫芦灵弹、回旋摄魂镰、符弹，外加雷符和飞剑两种下落物。
// 判定和轨迹都在 world.ts，这里只读位置画外形。青碧、暗紫、黄绿是玩家的，红橙黄是会伤人的，两边不混用。
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world } from '../../game/world'
import { ball, box, build, cone, lathe, makeCloth, plate, ring, send, tube, type Part } from './kit'
import { facet } from './weapons'

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler()
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Color()
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1)
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

// ───────── 几何体 ─────────
/** 飞剑：剑尖朝 +Z，以中点为原点。half = 半长 */
function flySword(half: number, w: number, c: { edge: string; core: string; metal: string; grip: string }, glow: number) {
  const L = half * 2, g0 = -half + L * 0.24 // 护手的位置
  const bl = half - g0
  const parts: Part[] = [
    // 剑身：菱形截面，沿 Y 画好再放倒
    { g: facet(lathe([[w * 0.72, 0], [w * 0.8, bl * 0.12], [w, bl * 0.72], [0.001, bl]], 4)).scale(1, 1, 0.32).rotateX(Math.PI / 2).translate(0, 0, g0), color: c.edge, glow },
    // 剑脊亮芯，比剑身厚一点，两面都露出来
    { g: facet(lathe([[w * 0.2, 0], [w * 0.3, bl * 0.5], [0.001, bl * 0.9]], 4)).scale(1, 1, 1.35).rotateX(Math.PI / 2).translate(0, 0, g0), color: c.core, glow: glow * 1.25 },
    // 护手：两翼向前收的云头
    { g: plate((s) => { s.moveTo(0, -w * 0.55); s.quadraticCurveTo(w * 1.3, -w * 0.7, w * 1.75, w * 0.75); s.quadraticCurveTo(w * 0.8, w * 0.2, 0, w * 0.75); s.quadraticCurveTo(-w * 0.8, w * 0.2, -w * 1.75, w * 0.75); s.quadraticCurveTo(-w * 1.3, -w * 0.7, 0, -w * 0.55) }, w * 0.45, 0, 5).rotateX(Math.PI / 2).translate(0, 0, g0), color: c.metal, glow: glow * 0.35 },
    { g: tube(w * 0.27, w * 0.3, L * 0.17, 6).rotateX(Math.PI / 2).translate(0, 0, g0 - L * 0.1), color: c.grip, glow: 0.2 },
    { g: facet(ball(w * 0.42, 6, 4)).translate(0, 0, -half + w * 0.42), color: c.metal, glow: glow * 0.35 },
  ]
  return build(parts)
}

/** 葫芦灵弹：圆头拖尾，长轴和半径同原来的 0.22 × 2.6 */
const spiritBolt = () => build([
  { g: lathe([[0.001, -0.572], [0.06, -0.36], [0.15, -0.02], [0.215, 0.26], [0.19, 0.44], [0.1, 0.54], [0.001, 0.572]], 9).rotateX(Math.PI / 2), color: '#9ccf4a', glow: 2.0 },
  { g: ring(0.215, 0.035, 12, 4).translate(0, 0, 0.24), color: '#eaffb0', glow: 2.6 },
])

/** 回旋镰：平躺的弯月，外径 1.5，配色和手里那把一样 */
function moonBlade() {
  const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2)
  const body = plate((s) => { s.absarc(0, 0, 1.42, 0, Math.PI * 1.25, false); s.quadraticCurveTo(-1.02, -0.25, -0.687, 0.364); s.absarc(0.35, 0.2, 1.05, Math.PI * 0.95, 0, true) }, 0.06, 0.02, 20)
  const edge = plate((s) => { s.absarc(0, 0, 1.5, 0, Math.PI * 1.25, false); s.absarc(0.05, 0.03, 1.33, Math.PI * 1.17, 0.18, true) }, 0.05, 0, 24)
  const barb = plate((s) => { s.moveTo(-0.62, 0.72); s.quadraticCurveTo(-0.34, 0.5, -0.12, 0.42); s.quadraticCurveTo(-0.2, 0.75, -0.3, 1.2); s.lineTo(-0.75, 1.0) }, 0.07, 0, 5)
  return build([
    { g: flat(body), color: '#33194f' },
    { g: flat(edge), color: '#e873f2', glow: 2.3 },
    { g: flat(barb), color: '#251138' },
    { g: facet(ball(0.17, 6, 4)).translate(-0.62, 0, -0.98), color: '#f08cff', glow: 2.4 },
    { g: ring(0.21, 0.04, 12, 5).rotateX(Math.PI / 2).translate(-0.62, 0.03, -0.98), color: '#b88a3a' },
  ])
}

/** 符弹：黄纸平躺，长 0.9、尖头朝前；中间一根亮芯保证从侧面看也在 */
function charm() {
  const flat = (g: THREE.BufferGeometry, y = 0) => g.rotateX(Math.PI / 2).translate(0, y, 0)
  return build([
    { g: flat(plate((s) => { s.moveTo(-0.13, -0.45); s.lineTo(0.13, -0.45); s.lineTo(0.13, 0.27); s.lineTo(0, 0.45); s.lineTo(-0.13, 0.27) }, 0.025, 0, 1)), color: '#ffa326', glow: 3.2 },
    // 朱砂符文：两面都有
    { g: box(0.05, 0.07, 0.5).translate(0, 0, -0.06), color: '#e8260c', glow: 2.2 },
    { g: box(0.17, 0.06, 0.05).translate(0, 0, 0.12), color: '#e8260c', glow: 2.2 },
    { g: box(0.17, 0.06, 0.05).translate(0, 0, -0.12), color: '#e8260c', glow: 2.2 },
    { g: facet(cone(0.075, 0.2, 4)).rotateX(Math.PI / 2).translate(0, 0, 0.34), color: '#fff0a8', glow: 3.4 },
  ])
}

/** 雷符：竖着的大符箓，下端收尖、尖端在原点，正反面都有符文 */
function thunderCharm() {
  const parts: Part[] = [
    { g: plate((s) => { s.moveTo(0, 0); s.lineTo(0.48, 0.42); s.lineTo(0.48, 2.1); s.lineTo(-0.48, 2.1); s.lineTo(-0.48, 0.42) }, 0.04, 0, 1), color: '#e08810', glow: 1.2 },
    // 朱红的边框和天头
    { g: box(0.05, 1.68, 0.07).translate(0.42, 1.26, 0), color: '#c8200a', glow: 1.3 },
    { g: box(0.05, 1.68, 0.07).translate(-0.42, 1.26, 0), color: '#c8200a', glow: 1.3 },
    { g: box(0.96, 0.16, 0.08).translate(0, 2.06, 0), color: '#c8200a', glow: 1.3 },
    // 中间一道闪电形的符文
    { g: plate((s) => { s.moveTo(0.14, 1.82); s.lineTo(-0.26, 1.08); s.lineTo(-0.02, 1.08); s.lineTo(-0.14, 0.42); s.lineTo(0.27, 1.26); s.lineTo(0.03, 1.26); s.lineTo(0.24, 1.82) }, 0.1, 0, 1), color: '#d8240c', glow: 2.2 },
  ]
  return build(parts)
}

/** 一段折线电弧：从原点向上 1 米，画的时候按需要拉长 */
function arcGeo() {
  const pts = [[0, 0], [0.2, 0.17], [-0.1, 0.3], [0.17, 0.5], [-0.2, 0.66], [0.06, 0.82], [0, 1]]
  const list: Part[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]
    const l = Math.hypot(x1 - x0, y1 - y0), r = 0.045 * (1 - i / 8)
    list.push({ g: tube(r * 0.8, r, l * 1.08, 4).rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), color: '#ffd868', glow: 4 })
  }
  return build(list)
}

/** 柔光拖尾：一张贴着飞行方向、始终转向镜头的片，头亮尾淡 */
function makeStreak() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vCol;
      void main(){ vUv = uv; vCol = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vCol;
      void main(){
        float x = abs(vUv.x - 0.5) * 2.0;
        // 头部 0.8 处最亮，往尾端收窄变淡
        float w = mix(0.25, 1.0, smoothstep(0.0, 0.75, vUv.y));
        float side = max(0.0, 1.0 - x / w); side *= side;
        float len = smoothstep(0.0, 0.8, vUv.y) * (1.0 - smoothstep(0.8, 1.0, vUv.y));
        gl_FragColor = vec4(vCol * side * len, 1.0);
      }`,
  })
}

// 下落的起点高度：飞剑在镜头里从画面上方进来，雷符先飘后坠
const SWORD_H = 12, CHARM_H = 9, CHARM_DROP = 0.62, CHARM_MID = 5.2
const SWORD_HALF = 1.4
/** 猎杀者和首领会同时放很多个，但每种都不会超过 hazards 的容量 */
const NB = world.bullets.length, NS = world.spears.length, NH = world.hazards.length
const NSTREAK = NB + NS + NH

// 拖尾写到哪里：每帧开头重置
let ns = 0, tails: THREE.InstancedMesh
const eye = new THREE.Vector3()
/** 拖尾：头部在 (x,y,z)，沿 -(dx,dy,dz) 拖 len 米 */
function trail(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, w: number, r: number, g: number, b: number) {
  _d.set(dx, dy, dz).normalize()
  _z.set(eye.x - x, eye.y - y, eye.z - z).normalize()
  _x.crossVectors(_d, _z).normalize()
  _z.crossVectors(_x, _d)
  _m.makeBasis(_x.multiplyScalar(w), _d.multiplyScalar(len), _z).setPosition(x, y, z)
  tails.setMatrixAt(ns, _m)
  tails.setColorAt(ns++, _c.setRGB(r, g, b))
}

export default function Projectiles() {
  const warm = useRef(0)
  const sword = useRef<THREE.InstancedMesh>(null!)
  const bolt = useRef<THREE.InstancedMesh>(null!)
  const moon = useRef<THREE.InstancedMesh>(null!)
  const paper = useRef<THREE.InstancedMesh>(null!)
  const fall = useRef<THREE.InstancedMesh>(null!)
  const thunder = useRef<THREE.InstancedMesh>(null!)
  const arcs = useRef<THREE.InstancedMesh>(null!)
  const streak = useRef<THREE.InstancedMesh>(null!)

  const R = useMemo(() => {
    const cloth = makeCloth({ roughness: 0.42, metalness: 0.12, rim: [0.12, 0.2, 0.24], rimPower: 2.8, ambient: 0.16 })
    // 光片默认竖直，枢轴在头部（uv.y = 0.8 的位置）
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, -0.3, 0)
    return {
      mat: cloth.m, streakMat: makeStreak(), quad,
      sword: flySword(1.3, 0.17, { edge: '#0fae90', core: '#c8fff0', metal: '#1a6e68', grip: '#1c2438' }, 2.3),
      fall: flySword(SWORD_HALF, 0.25, { edge: '#ff9a1f', core: '#fff0b0', metal: '#d9761a', grip: '#5a1408' }, 2.3),
      bolt: spiritBolt(), moon: moonBlade(), paper: charm(), thunder: thunderCharm(), arc: arcGeo(),
      streakColor: new THREE.InstancedBufferAttribute(new Float32Array(NSTREAK * 3), 3).setUsage(THREE.DynamicDrawUsage),
    }
  }, [])

  // 下落方向在出现的那一刻定下来，之后不变，免得首领移动时飞剑跟着晃
  const lean = useMemo(() => new Float32Array(NH * 2), [])
  const lastT = useMemo(() => new Float32Array(NH).fill(1e9), [])

  useFrame(({ camera }) => {
    const t = world.time
    ns = 0; tails = streak.current; eye.copy(camera.position)
    let a = 0, b = 0, c = 0
    for (let i = 0; i < NS; i++) {
      const s = world.spears[i]
      if (!s.active) continue
      if (s.kind === 0) {
        _e.set(0, Math.atan2(s.dx, s.dz), t * 5 + i, 'YXZ')
        sword.current.setMatrixAt(a++, _m.compose(_p.set(s.x, s.y, s.z), _q.setFromEuler(_e), _s.set(1, 1, 1)))
        trail(s.x + s.dx * 0.2, s.y, s.z + s.dz * 0.2, s.dx, 0, s.dz, 5, 0.75, 0.12, 1.1, 0.85)
      } else if (s.kind === 1) {
        _q.setFromAxisAngle(UP, Math.atan2(s.dx, s.dz))
        bolt.current.setMatrixAt(b++, _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(1, 1, 1)))
        trail(s.x + s.dx * 0.3, s.y, s.z + s.dz * 0.3, s.dx, 0, s.dz, 2, 0.8, 0.55, 0.85, 0.25)
      } else if (c < 4) {
        _q.setFromAxisAngle(UP, -t * 22)
        moon.current.setMatrixAt(c++, _m.compose(_p.set(s.x, s.y, s.z), _q, _s.set(1, 1, 1)))
      }
    }
    send(sword.current, a, warm.current < 3)
    send(bolt.current, b, warm.current < 3)
    send(moon.current, c, warm.current < 3)

    let n = 0
    for (let i = 0; i < NB; i++) {
      const o = world.bullets[i]
      if (!o.active) continue
      // 符面朝上，绕长轴左右轻摆，不会整个侧过去
      _e.set(0, Math.atan2(o.vx, o.vz), Math.sin(t * 9 + i * 1.7) * 0.5, 'YXZ')
      paper.current.setMatrixAt(n++, _m.compose(_p.set(o.x, o.y, o.z), _q.setFromEuler(_e), _s.set(1, 1, 1)))
      const v = Math.hypot(o.vx, o.vz) || 1
      trail(o.x + (o.vx / v) * 0.3, o.y, o.z + (o.vz / v) * 0.3, o.vx, 0, o.vz, 1.9, 0.75, 1.5, 0.55, 0.08)
    }
    send(paper.current, n, warm.current < 3)

    let f = 0, th = 0, ar = 0
    for (let i = 0; i < NH; i++) {
      const h = world.hazards[i]
      if (!h.active) { lastT[i] = 1e9; continue }
      if (h.t < lastT[i]) {
        const bo = world.boss
        const yaw = h.src === 2 && bo.active ? Math.atan2(bo.x - h.x, bo.z - h.z) : i * 2.4 + h.x
        lean[i * 2] = Math.sin(yaw); lean[i * 2 + 1] = Math.cos(yaw)
      }
      lastT[i] = h.t
      if (h.src === 0) continue
      if (h.src === 3) {
        // 天雷：蓄势时地面窜起小电弧，最后 0.14 秒从高处劈下来，正好在判定时触地
        const left = h.delay - h.t, fl = Math.floor(t * 26) + i * 5
        if (left < 0.14) {
          for (let q = 0; q < 2; q++) {
            _q.setFromAxisAngle(UP, (fl % 3) * 0.4 + q)
            arcs.current.setMatrixAt(ar++, _m.compose(_p.set(h.x, 0, h.z), _q, _s.set((fl & 1 ? 1 : -1) * (q ? 2 : 3.6), 17, 2.4)))
          }
          trail(h.x, 0.4, h.z, 0, -1, 0, 17, 2.2, 1.8, 0.9, 0.25)
        } else if (h.t > h.delay * 0.35 && fl % 2) {
          const a = fl * 2.4, r = h.r * (0.25 + 0.5 * ((fl * 0.37) % 1))
          _q.setFromEuler(_e.set(0, a, 0.9))
          arcs.current.setMatrixAt(ar++, _m.compose(_p.set(h.x + Math.sin(a) * r, 0.1, h.z + Math.cos(a) * r), _q, _s.set(1.2, 1.9, 1.2)))
        }
        continue
      }
      const k = clamp01(h.t / h.delay), lx = lean[i * 2], lz = lean[i * 2 + 1]
      if (h.src === 2) {
        // 剑尖沿自己的轴线落到圈心：k=1 时正好触地
        const grow = clamp01(k / 0.12), dist = SWORD_H * (1 - k ** 1.9)
        _d.set(-lx * 0.24, -1, -lz * 0.24).normalize()
        _q.setFromUnitVectors(FWD, _d).multiply(_q2.setFromAxisAngle(FWD, t * 3 + i))
        const tail = dist + SWORD_HALF
        fall.current.setMatrixAt(f++, _m.compose(_p.set(h.x - _d.x * tail, -_d.y * tail, h.z - _d.z * tail), _q, _s.set(grow, grow, grow)))
        const g = 0.5 + k * 1.1, dx = _d.x, dy = _d.y, dz = _d.z
        trail(h.x - dx * (dist + 0.5), -dy * (dist + 0.5), h.z - dz * (dist + 0.5), dx, dy, dz, (2.5 + k * 4) * grow, 1.3, g, g * 0.42, g * 0.06)
      } else {
        // 前段左右飘着往下，后段收住摆动、直坠圈心
        const drift = clamp01(k / CHARM_DROP), drop = clamp01((k - CHARM_DROP) / (1 - CHARM_DROP))
        const sway = (1 - drift) ** 1.3, grow = clamp01(k / 0.1)
        const y = CHARM_H - (CHARM_H - CHARM_MID) * drift - CHARM_MID * drop ** 2.2
        const x = h.x + lx * Math.sin(k * 16) * 1.3 * sway, z = h.z + lz * Math.sin(k * 16) * 1.3 * sway
        // 符面始终大致朝着镜头（镜头固定在 +Z 一侧的高处），坠落时竖直
        _e.set(-0.7 * (1 - drop), Math.sin(k * 13) * 0.8 * (1 - drift), Math.cos(k * 16) * 0.5 * sway, 'YXZ')
        thunder.current.setMatrixAt(th++, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(grow, grow, grow)))
        // 电弧：悬停时绕着符闪，坠落时从高处劈下来追着它
        const fl = Math.floor(t * 24) + i * 3
        const flip = fl & 1 ? 1 : -1
        if (drop > 0) {
          const top = CHARM_MID + 3 - y
          _q.setFromAxisAngle(UP, (fl % 3) * 0.35)
          arcs.current.setMatrixAt(ar++, _m.compose(_p.set(x, y + 2.0, z), _q, _s.set(flip * 1.5, Math.max(1.2, top - 0.6), 1.5)))
          trail(x, y + 1.5, z - 0.1, 0, -1, 0, 2.5 + drop * 4.5, 1.7, 1.2, 0.5, 0.07)
        } else if (fl % 3 !== 0) {
          _q.setFromEuler(_e.set(0, fl * 1.3, 0.5 * flip))
          arcs.current.setMatrixAt(ar++, _m.compose(_p.set(x + Math.sin(fl) * 0.5, y + 0.1, z + 0.1), _q, _s.set(1.1 * grow, 2.1 * grow, 1.1 * grow)))
        }
      }
    }
    send(fall.current, f, warm.current < 3)
    send(thunder.current, th, warm.current < 3)
    send(arcs.current, ar, warm.current < 3)
    send(streak.current, ns, warm.current < 3)
    warm.current++
  }, -1)

  return (
    <>
      <instancedMesh ref={sword} args={[R.sword, R.mat, NS]} frustumCulled={false} />
      <instancedMesh ref={bolt} args={[R.bolt, R.mat, NS]} frustumCulled={false} />
      <instancedMesh ref={moon} args={[R.moon, R.mat, 4]} frustumCulled={false} />
      <instancedMesh ref={paper} args={[R.paper, R.mat, NB]} frustumCulled={false} />
      <instancedMesh ref={fall} args={[R.fall, R.mat, NH]} frustumCulled={false} />
      <instancedMesh ref={thunder} args={[R.thunder, R.mat, NH]} frustumCulled={false} />
      <instancedMesh ref={arcs} args={[R.arc, R.mat, NH * 2]} frustumCulled={false} />
      {/* 排在危险预警（8）之前画，红圈永远压在光尾上面 */}
      <instancedMesh ref={streak} args={[R.quad, R.streakMat, NSTREAK]} instanceColor={R.streakColor} frustumCulled={false} renderOrder={6} />
    </>
  )
}
