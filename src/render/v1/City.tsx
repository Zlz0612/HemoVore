// 夜晚都市广场：建筑群（实例化 + 程序化窗户）、路面、路灯、车辆、霓虹招牌
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { AVENUE, AVENUE_END, OBSTACLES, PLAZA } from '../../game/config'
import { makeBuildingMaterial } from '../materials'

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: number) {
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat) }
  return t
}

function asphalt() {
  return canvasTex(512, 512, (c) => {
    c.fillStyle = '#34343c'; c.fillRect(0, 0, 512, 512)
    const img = c.getImageData(0, 0, 512, 512)
    for (let i = 0; i < img.data.length; i += 4) {
      const n = Math.random() * 22 - 11
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n + 1
    }
    c.putImageData(img, 0, 0)
    c.globalAlpha = 0.18
    for (let k = 0; k < 40; k++) {
      c.fillStyle = Math.random() < 0.5 ? '#1e1e24' : '#46464e'
      c.beginPath(); c.ellipse(Math.random() * 512, Math.random() * 512, 10 + Math.random() * 60, 6 + Math.random() * 30, Math.random() * 3, 0, 7); c.fill()
    }
  }, 40)
}

function tiles() {
  return canvasTex(512, 512, (c) => {
    c.fillStyle = '#2c2a30'; c.fillRect(0, 0, 512, 512)
    const n = 8, s = 512 / n
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 62 + Math.random() * 18
      c.fillStyle = `rgb(${v},${v - 2},${v + 2})`
      c.fillRect(i * s + 2, j * s + 2, s - 4, s - 4)
      c.globalAlpha = 0.25
      for (let k = 0; k < 30; k++) { c.fillStyle = Math.random() < 0.5 ? '#111' : '#444'; c.fillRect(i * s + Math.random() * s, j * s + Math.random() * s, 2, 2) }
      c.globalAlpha = 1
    }
  }, 10)
}

function neonTex(text: string, color: string, vertical: boolean) {
  const W = vertical ? 128 : 384, H = vertical ? 384 : 128
  return canvasTex(W, H, (c) => {
    c.fillStyle = '#050307'; c.fillRect(0, 0, W, H)
    c.strokeStyle = color; c.lineWidth = 5; c.shadowColor = color; c.shadowBlur = 18
    c.strokeRect(8, 8, W - 16, H - 16)
    c.fillStyle = '#ffffff'
    c.font = `900 ${vertical ? 92 : 84}px "Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif`
    c.textAlign = 'center'; c.textBaseline = 'middle'
    c.shadowBlur = 24
    if (vertical) {
      const chars = [...text]
      chars.forEach((ch, i) => c.fillText(ch, W / 2, H / 2 + (i - (chars.length - 1) / 2) * 104))
    } else c.fillText(text, W / 2, H / 2 + 4)
    c.globalCompositeOperation = 'source-atop'
    c.fillStyle = color; c.globalAlpha = 0.55; c.fillRect(0, 0, W, H)
  })
}

interface Rect { x0: number; x1: number; z0: number; z1: number }
function genBuildings() {
  const rnd = mulberry32(1337)
  const out: { x: number; z: number; w: number; d: number; h: number }[] = []
  const split = (r: Rect, depth: number) => {
    const w = r.x1 - r.x0, d = r.z1 - r.z0
    if ((w > 26 || d > 26) && depth < 8) {
      const gap = 2.2
      if (w >= d) {
        const m = r.x0 + w * (0.35 + rnd() * 0.3)
        split({ ...r, x1: m - gap / 2 }, depth + 1); split({ ...r, x0: m + gap / 2 }, depth + 1)
      } else {
        const m = r.z0 + d * (0.35 + rnd() * 0.3)
        split({ ...r, z1: m - gap / 2 }, depth + 1); split({ ...r, z0: m + gap / 2 }, depth + 1)
      }
      return
    }
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2
    const far = Math.hypot(cx, cz)
    const h = 12 + rnd() * 26 + (far > 70 ? rnd() * 40 : 0) + (rnd() < 0.12 ? 35 : 0)
    out.push({ x: cx, z: cz, w: w - 0.6, d: d - 0.6, h })
  }
  const E = 140, m = 1.6
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const rects: Rect[] = [
      { x0: AVENUE + m, x1: E, z0: PLAZA + m, z1: E },
      { x0: PLAZA + m, x1: E, z0: AVENUE + m, z1: PLAZA + m - 2.2 },
    ]
    for (const r of rects) {
      const before = out.length
      split(r, 0)
      for (let i = before; i < out.length; i++) { out[i].x *= sx; out[i].z *= sz }
    }
  }
  return out
}

function Buildings() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const list = useMemo(() => genBuildings(), [])
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), [])
  const mat = useMemo(() => makeBuildingMaterial(), [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    list.forEach((b, i) => { m.makeScale(b.w, b.h, b.d); m.setPosition(b.x, 0, b.z); ref.current.setMatrixAt(i, m) })
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [list])
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} />
}

function Ground() {
  const a = useMemo(() => asphalt(), [])
  const t = useMemo(() => tiles(), [])
  const marks = useMemo(() => {
    const arr: { x: number; z: number; w: number; d: number; c: string }[] = []
    // 大道中线虚线 + 斑马线
    for (let k = PLAZA + 4; k < 140; k += 6) {
      for (const s of [-1, 1]) {
        arr.push({ x: 0, z: s * k, w: 0.25, d: 3, c: '#b8902a' })
        arr.push({ x: s * k, z: 0, w: 3, d: 0.25, c: '#b8902a' })
      }
    }
    for (const s of [-1, 1]) for (let i = -6; i <= 6; i += 1.6) {
      arr.push({ x: i, z: s * (PLAZA + 2.2), w: 0.8, d: 3, c: '#9a9a9a' })
      arr.push({ x: s * (PLAZA + 2.2), z: i, w: 3, d: 0.8, c: '#9a9a9a' })
    }
    return arr
  }, [])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow={false}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial map={a} roughness={0.72} metalness={0.05} color="#c4c4cc" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.006}>
        <planeGeometry args={[PLAZA * 2, PLAZA * 2]} />
        <meshStandardMaterial map={t} roughness={0.6} metalness={0.1} color="#d8d4de" />
      </mesh>
      {/* 广场中心装饰环 */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
        <ringGeometry args={[9, 9.6, 64]} />
        <meshStandardMaterial color="#2c2a32" roughness={0.8} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
        <ringGeometry args={[14, 14.3, 64]} />
        <meshStandardMaterial color="#29272e" roughness={0.8} />
      </mesh>
      {/* 人行道路缘 */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * (PLAZA + 0.8), 0.08, (PLAZA + AVENUE) / 2 + 0.8]}><boxGeometry args={[1.6, 0.16, PLAZA - AVENUE]} /><meshStandardMaterial color="#3a3a40" /></mesh>
          <mesh position={[s * (PLAZA + 0.8), 0.08, -(PLAZA + AVENUE) / 2 - 0.8]}><boxGeometry args={[1.6, 0.16, PLAZA - AVENUE]} /><meshStandardMaterial color="#3a3a40" /></mesh>
          <mesh position={[(PLAZA + AVENUE) / 2 + 0.8, 0.08, s * (PLAZA + 0.8)]}><boxGeometry args={[PLAZA - AVENUE, 0.16, 1.6]} /><meshStandardMaterial color="#3a3a40" /></mesh>
          <mesh position={[-(PLAZA + AVENUE) / 2 - 0.8, 0.08, s * (PLAZA + 0.8)]}><boxGeometry args={[PLAZA - AVENUE, 0.16, 1.6]} /><meshStandardMaterial color="#3a3a40" /></mesh>
        </group>
      ))}
      {marks.map((m, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[m.x, 0.01, m.z]}>
          <planeGeometry args={[m.w, m.d]} />
          <meshStandardMaterial color={m.c} roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

function Lamps() {
  const spots = useMemo(() => {
    const s: [number, number][] = []
    for (const k of [-30, -16, 16, 30]) { s.push([k, PLAZA - 1.5], [k, -PLAZA + 1.5], [PLAZA - 1.5, k], [-PLAZA + 1.5, k]) }
    for (let k = PLAZA + 8; k <= AVENUE_END + 10; k += 14) for (const sg of [-1, 1]) {
      s.push([AVENUE - 1, sg * k], [-AVENUE + 1, sg * k], [sg * k, AVENUE - 1], [sg * k, -AVENUE + 1])
    }
    return s
  }, [])
  const poleRef = useRef<THREE.InstancedMesh>(null!)
  const headRef = useRef<THREE.InstancedMesh>(null!)
  const poolRef = useRef<THREE.InstancedMesh>(null!)
  const poolMat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; float k = pow(1.0 - r, 2.2); gl_FragColor = vec4(vec3(1.0, 0.6, 0.3) * k * 0.32, 1.0); }',
  }), [])
  const poolGeo = useMemo(() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    spots.forEach(([x, z], i) => {
      m.makeTranslation(x, 3.5, z); poleRef.current.setMatrixAt(i, m)
      m.makeTranslation(x, 7.0, z); headRef.current.setMatrixAt(i, m)
      m.makeScale(6.5, 1, 6.5); m.setPosition(x, 0.03, z); poolRef.current.setMatrixAt(i, m)
    })
    for (const r of [poleRef, headRef, poolRef]) { r.current.instanceMatrix.needsUpdate = true; r.current.computeBoundingSphere() }
  }, [spots])
  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, spots.length]}>
        <cylinderGeometry args={[0.08, 0.12, 7, 6]} />
        <meshStandardMaterial color="#202228" metalness={0.7} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, spots.length]}>
        <boxGeometry args={[0.6, 0.18, 0.6]} />
        <meshBasicMaterial color={[4, 2.6, 1.3]} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={poolRef} args={[poolGeo, poolMat, spots.length]} renderOrder={1} />
    </group>
  )
}

function Vehicles() {
  const sirenR = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.2, 0.2), toneMapped: false }), [])
  const sirenB = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.6, 6), toneMapped: false }), [])
  const tail = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 0.1), toneMapped: false }), [])
  const head = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 2.6), toneMapped: false }), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const ph = Math.floor(t * 6) % 2
    sirenR.color.setRGB(ph ? 7 : 0.4, 0.2, 0.2)
    sirenB.color.setRGB(0.2, 0.6, ph ? 0.6 : 7)
  })
  return (
    <group>
      {OBSTACLES.map((o, i) => {
        if (o.kind === 'barrier') {
          return (
            <group key={i} position={[o.x, 0, o.z]}>
              <mesh position-y={0.5}><boxGeometry args={[o.hw * 2, 1, o.hd * 2]} /><meshStandardMaterial color="#6b6a66" roughness={0.9} /></mesh>
              <mesh position-y={0.85}><boxGeometry args={[o.hw * 2 + 0.02, 0.12, o.hd * 2 + 0.02]} /><meshStandardMaterial color="#b07a10" emissive="#3a2000" roughness={0.6} /></mesh>
            </group>
          )
        }
        const along = o.hd > o.hw
        const L = (along ? o.hd : o.hw) * 2, W = (along ? o.hw : o.hd) * 2
        const color = o.kind === 'police' ? '#e8e8ea' : o.kind === 'van' ? '#3a4a5a' : ['#5a1a1a', '#1d2a3a', '#2a2a2a'][i % 3]
        const H = o.kind === 'van' ? 2.2 : 1.45
        return (
          <group key={i} position={[o.x, 0, o.z]} rotation-y={along ? 0 : Math.PI / 2}>
            <mesh position-y={0.55}><boxGeometry args={[W, 0.75, L]} /><meshStandardMaterial color={color} metalness={0.6} roughness={0.35} /></mesh>
            <mesh position={[0, o.kind === 'van' ? 1.35 : 1.1, o.kind === 'van' ? 0.3 : -0.2]}>
              <boxGeometry args={[W * 0.88, o.kind === 'van' ? 1.3 : 0.55, L * (o.kind === 'van' ? 0.8 : 0.5)]} />
              <meshStandardMaterial color={o.kind === 'police' ? '#16181c' : '#0c0d10'} metalness={0.9} roughness={0.15} />
            </mesh>
            {o.kind === 'police' && (
              <>
                <mesh position={[-0.3, 1.45, -0.2]} material={sirenR}><boxGeometry args={[0.5, 0.14, 0.3]} /></mesh>
                <mesh position={[0.3, 1.45, -0.2]} material={sirenB}><boxGeometry args={[0.5, 0.14, 0.3]} /></mesh>
                <mesh position={[0, 0.62, 0]}><boxGeometry args={[W + 0.01, 0.2, L * 0.5]} /><meshStandardMaterial color="#10204a" /></mesh>
              </>
            )}
            <mesh position={[-W * 0.35, 0.65, -L / 2 - 0.01]} material={tail}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
            <mesh position={[W * 0.35, 0.65, -L / 2 - 0.01]} material={tail}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
            <mesh position={[-W * 0.35, 0.65, L / 2 + 0.01]} material={head}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
            <mesh position={[W * 0.35, 0.65, L / 2 + 0.01]} material={head}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
            {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b], k) => (
              <mesh key={k} position={[a * W * 0.46, 0.3, b * L * 0.32]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.3, 0.3, 0.2, 10]} /><meshStandardMaterial color="#0a0a0a" roughness={0.9} /></mesh>
            ))}
          </group>
        )
      })}
      {/* 大道尽头的封锁线 */}
      {[[0, AVENUE_END + 1, 0], [0, -AVENUE_END - 1, 0], [AVENUE_END + 1, 0, 1], [-AVENUE_END - 1, 0, 1]].map(([x, z, r], i) => (
        <group key={'blk' + i} position={[x, 0, z]} rotation-y={r ? Math.PI / 2 : 0}>
          {[-6, -2, 2, 6].map((k) => (
            <group key={k} position-x={k}>
              <mesh position-y={0.5}><boxGeometry args={[3.6, 1, 0.8]} /><meshStandardMaterial color="#5f5e5a" roughness={0.9} /></mesh>
              <mesh position-y={1.15} material={(k + i) % 4 === 0 ? sirenR : sirenB}><boxGeometry args={[0.25, 0.25, 0.25]} /></mesh>
            </group>
          ))}
        </group>
      ))}
    </group>
  )
}

const SIGNS: { t: string; c: string; v: boolean }[] = [
  { t: '血站', c: '#ff2340', v: true }, { t: '药房', c: '#33ffb0', v: true }, { t: '24H', c: '#ffcc33', v: false },
  { t: '旅馆', c: '#ff44dd', v: true }, { t: 'BAR', c: '#38c8ff', v: false }, { t: '拉面', c: '#ff7a2a', v: true },
  { t: '当铺', c: '#ffe14a', v: true }, { t: '网吧', c: '#5a7dff', v: true }, { t: 'HOTEL', c: '#ff3a6a', v: false },
  { t: '诊所', c: '#33ffd0', v: true }, { t: '夜宵', c: '#ff5a3a', v: true }, { t: 'KTV', c: '#c04aff', v: false },
  { t: '回收', c: '#9aff3a', v: true }, { t: '烧烤', c: '#ff8a2a', v: true }, { t: 'CLUB', c: '#ff2ab0', v: false },
  { t: '彩票', c: '#ff3333', v: true },
]
function Neon() {
  const items = useMemo(() => {
    const out: { pos: [number, number, number]; rot: number; tex: THREE.Texture; w: number; h: number }[] = []
    const off = [-30, -17, 17, 30]
    let k = 0
    const sides: [number, number, number][] = [[0, 1, Math.PI], [0, -1, 0], [1, 0, -Math.PI / 2], [-1, 0, Math.PI / 2]]
    for (const [sx, sz, rot] of sides) {
      for (const o of off) {
        const s = SIGNS[k++ % SIGNS.length]
        const d = PLAZA + 1.5
        const x = sx ? sx * d : o, z = sz ? sz * d : o
        out.push({ pos: [x - sx * 0.1, s.v ? 8 + (k % 3) * 2 : 5 + (k % 2) * 6, z - sz * 0.1], rot, tex: neonTex(s.t, s.c, s.v), w: s.v ? 1.6 : 4.2, h: s.v ? 4.8 : 1.4 })
      }
    }
    return out
  }, [])
  return (
    <group>
      {items.map((it, i) => (
        <mesh key={i} position={it.pos} rotation-y={it.rot}>
          <planeGeometry args={[it.w, it.h]} />
          <meshBasicMaterial map={it.tex} toneMapped={false} color={[2.2, 2.2, 2.2]} />
        </mesh>
      ))}
    </group>
  )
}

export function City() {
  return (
    <group>
      <Ground />
      <Buildings />
      <Lamps />
      <Vehicles />
      <Neon />
    </group>
  )
}
