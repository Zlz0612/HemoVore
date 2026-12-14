// 关卡布景：楼栋（实例化 + 程序化窗户）、路面、路缘、路灯、障碍物、霓虹招牌、封锁线。
// 布局由当前关卡的场地程序化生成（layout.ts）；demo=true 时换成第一版的风格化材质。
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBox } from '@react-three/drei'
import { ARENAS, PYLONS, type ArenaDef, type Obstacle } from '../game/arena'
import { buildLayout, type Box, type Layout } from './layout'
import { makeGroundPBR, makeWorldPBR } from './realMaterials'
import { buildGroundMask, burlapTex, containerTex, crateTex, hazardTex, MASK_E, repeatTex, techPanelTex } from './groundTex'
import { GroundDecals } from './GroundDecals'
import { applyCutaway, makeBuildingMaterial, shared } from './materials'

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

function asphaltTex() {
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
function tilesTex() {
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
  })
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

/** 一组轴对齐方盒的实例化网格（路缘、标线） */
function BoxSet({ items, h, y, mat, shadows }: { items: Box[]; h: number; y: number; mat: THREE.Material; shadows?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    items.forEach((b, i) => { m.makeScale(b.w, h, b.d); m.setPosition(b.x, y, b.z); ref.current.setMatrixAt(i, m) })
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [items, h, y])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} receiveShadow={shadows} castShadow={shadows} />
}

function Buildings({ L, A, demo }: { L: Layout; A: ArenaDef; demo: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), [])
  const mat = useMemo(() => applyCutaway(demo
    ? makeBuildingMaterial()
    : makeWorldPBR({ side: A.theme.facade[0], sideB: A.theme.facade[1], top: A.theme.top, scale: A.theme.facadeScale, topScale: 4, windows: true })), [A, demo])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    L.buildings.forEach((b, i) => { m.makeScale(b.w, b.h, b.d); m.setPosition(b.x, 0, b.z); ref.current.setMatrixAt(i, m) })
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [L])
  return <instancedMesh ref={ref} args={[geo, mat, L.buildings.length]} castShadow={!demo} receiveShadow={!demo} />
}

/** 每关地面的铺装：分隔带石材与图案 */
const GROUND_STYLE: { pattern: number; alt?: string; altScale?: number; altTint?: THREE.Color }[] = [
  { pattern: 1, alt: 'concrete_pavement', altScale: 3, altTint: new THREE.Color(1.08, 1.03, 0.96) },
  { pattern: 2 },
  { pattern: 3 },
]

function Ground({ L, A, demo, level }: { L: Layout; A: ArenaDef; demo: boolean; level: number }) {
  const mask = useMemo(() => demo ? null : buildGroundMask(A, L), [A, L, demo])
  useEffect(() => () => mask?.dispose(), [mask])
  const mats = useMemo(() => demo
    ? {
      road: new THREE.MeshStandardMaterial({ map: asphaltTex(), roughness: 0.72, metalness: 0.05, color: A.theme.v1Road }),
      plaza: new THREE.MeshStandardMaterial({ map: tilesTex(), roughness: 0.6, metalness: 0.1, color: A.theme.v1Plaza }),
      curb: new THREE.MeshStandardMaterial({ color: '#3a3a40' }),
      paint: new THREE.MeshStandardMaterial({ color: '#b8902a', roughness: 0.6 }),
    }
    : {
      road: makeGroundPBR({
        base: A.theme.road, scale: 5, mask: mask!, maskE: MASK_E, rain: A.theme.weather === 'rain',
        stochastic: A.theme.road.startsWith('asphalt'), patchDark: A.theme.road.startsWith('asphalt'),
      }),
      plaza: makeGroundPBR({
        base: A.theme.plaza, scale: A.theme.plazaScale, mask: mask!, maskE: MASK_E, rain: A.theme.weather === 'rain',
        ...GROUND_STYLE[level] ?? { pattern: 0 }, pylons: GROUND_STYLE[level]?.pattern === 3 ? PYLONS : undefined,
      }),
      curb: makeWorldPBR({ side: 'concrete_pavement', scale: 2 }),
      paint: new THREE.MeshStandardMaterial({ color: '#9a7a24', roughness: 0.75, transparent: true, opacity: 0.6 }),
    }, [A, demo, mask, level])
  // Demo 版的广场贴图按每块广场的尺寸重复
  const plazaMats = useMemo(() => L.plazas.map(([x0, x1]) => {
    if (!demo) return mats.plaza
    const m = (mats.plaza as THREE.MeshStandardMaterial).clone()
    m.map = (mats.plaza as THREE.MeshStandardMaterial).map!.clone()
    m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping
    m.map.repeat.set((x1 - x0) / 8, (x1 - x0) / 8)
    m.map.needsUpdate = true
    return m
  }), [L, mats, demo])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} material={mats.road} receiveShadow={!demo}>
        <planeGeometry args={[400, 400]} />
      </mesh>
      {L.plazas.map(([x0, x1, z0, z1], i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0.006, (z0 + z1) / 2]} material={plazaMats[i]} receiveShadow={!demo}>
          <planeGeometry args={[x1 - x0, z1 - z0]} />
        </mesh>
      ))}
      {/* 广场中心装饰环（中央没有障碍物时）；写实版由地面着色器画 */}
      {demo && A.obstacles.every((o) => Math.hypot(o.x, o.z) > 6) && L.plazas.some(([a, b]) => b - a > 60) && (
        <>
          <mesh rotation-x={-Math.PI / 2} position-y={0.012} material={mats.curb}><ringGeometry args={[9, 9.6, 64]} /></mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.012} material={mats.curb}><ringGeometry args={[14, 14.3, 64]} /></mesh>
        </>
      )}
      <BoxSet items={L.curbs} h={0.16} y={0.08} mat={mats.curb} shadows={!demo} />
      {demo ? <BoxSet items={L.dashes} h={0.01} y={0.012} mat={mats.paint} /> : <GroundDecals A={A} L={L} />}
    </group>
  )
}

function Lamps({ L, demo }: { L: Layout; demo: boolean }) {
  const spots = L.lamps
  const poleRef = useRef<THREE.InstancedMesh>(null!)
  const headRef = useRef<THREE.InstancedMesh>(null!)
  const poolRef = useRef<THREE.InstancedMesh>(null!)
  const poolMat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; float k = pow(1.0 - r, 2.2); gl_FragColor = vec4(vec3(1.0, 0.6, 0.3) * k * ${demo ? '0.32' : '0.45'}, 1.0); }`,
  }), [demo])
  const poolGeo = useMemo(() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    spots.forEach(([x, z], i) => {
      m.makeTranslation(x, 3.5, z); poleRef.current.setMatrixAt(i, m)
      m.makeTranslation(x, 7.0, z); headRef.current.setMatrixAt(i, m)
      m.makeScale(demo ? 6.5 : 9, 1, demo ? 6.5 : 9); m.setPosition(x, 0.03, z); poolRef.current.setMatrixAt(i, m)
    })
    for (const r of [poleRef, headRef, poolRef]) { r.current.instanceMatrix.needsUpdate = true; r.current.computeBoundingSphere() }
  }, [spots, demo])
  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, spots.length]}>
        <cylinderGeometry args={[0.08, 0.12, 7, 6]} />
        <meshStandardMaterial color="#2a2c30" metalness={0.8} roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, spots.length]}>
        <boxGeometry args={[0.6, 0.18, 0.6]} />
        <meshBasicMaterial color={[4, 2.6, 1.3]} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={poolRef} args={[poolGeo, poolMat, spots.length]} renderOrder={1} />
    </group>
  )
}

type ContainerMat = THREE.Material | { side: THREE.Material; end: THREE.Material }
/** 集装箱六个面：长边是瓦楞 + 字样，短边是箱门。BoxGeometry 的面顺序：+x −x +y −y +z −z */
function containerFaces(m: ContainerMat, longZ: boolean): THREE.Material | THREE.Material[] {
  if (m instanceof THREE.Material) return m
  return longZ ? [m.side, m.side, m.side, m.side, m.end, m.end] : [m.end, m.end, m.side, m.side, m.side, m.side]
}

function useGlow(r: number, g: number, b: number) {
  return useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false }), [r, g, b])
}

function Props({ A, L, demo }: { A: ArenaDef; L: Layout; demo: boolean }) {
  const sirenR = useGlow(6, 0.2, 0.2)
  const sirenB = useGlow(0.2, 0.6, 6)
  const tail = useGlow(3, 0.1, 0.1)
  const head = useGlow(3, 3, 2.6)
  const pylonGlow = useGlow(2.4, 2, 3.4)
  const coreGlow = useGlow(5, 0.4, 0.3)
  const mats = useMemo(() => {
    const paint = (c: string) => demo
      ? new THREE.MeshStandardMaterial({ color: c, metalness: 0.6, roughness: 0.35 })
      : new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.55, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.08 })
    const pbr = (side: string, scale: number, tint?: string) => demo
      ? new THREE.MeshStandardMaterial({ color: tint ?? '#6b6a66', roughness: 0.85, metalness: side === 'metal_plate' ? 0.6 : 0.05 })
      : makeWorldPBR({ side, scale, tint, metal: tint && side === 'metal_plate' ? 0.2 : 1 })
    const uvMat = (t: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture }, extra: THREE.MeshStandardMaterialParameters) =>
      new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, ...extra })
    const container = (c: string) => {
      const side = uvMat(containerTex(false), { color: c, metalness: 0.45, roughness: 0.62 })
      const end = uvMat(containerTex(true), { color: c, metalness: 0.45, roughness: 0.62 })
      return { side, end }
    }
    const tech = techPanelTex()
    const techMat = (rx: number, ry: number) => uvMat(repeatTex(tech, rx, ry), { color: '#c4c8d0', metalness: 0.85, roughness: 1 })
    return {
      concrete: pbr('concrete_wall_003', 1.6),
      hazard: demo
        ? new THREE.MeshStandardMaterial({ color: '#a8781a', roughness: 0.7, metalness: 0.1, emissive: '#3a2000' })
        : uvMat(hazardTex(), { roughness: 0.75, metalness: 0.05 }),
      glass: demo ? new THREE.MeshStandardMaterial({ color: '#0c0d10', metalness: 0.9, roughness: 0.15 }) : new THREE.MeshPhysicalMaterial({ color: '#05070a', metalness: 0.2, roughness: 0.04, clearcoat: 1 }),
      tire: new THREE.MeshStandardMaterial({ color: '#0c0c0c', roughness: 0.95 }),
      stripe: new THREE.MeshStandardMaterial({ color: '#10204a', roughness: 0.4 }),
      sand: demo ? new THREE.MeshStandardMaterial({ color: '#7d6c4c', roughness: 1 }) : uvMat(burlapTex(), { roughness: 1, metalness: 0 }),
      metal: pbr('metal_plate', 2, '#8a8e96'),
      crate: demo ? pbr('metal_plate', 1.5, '#6a5a3a') : uvMat(crateTex(), { roughness: 0.85, metalness: 0.05 }),
      containers: demo
        ? [pbr('metal_plate', 2.5, '#8a3424'), pbr('metal_plate', 2.5, '#2e5578'), pbr('metal_plate', 2.5, '#6a6a2c')]
        : [container('#9a3a26'), container('#2e5a80'), container('#6e6e30')],
      /** 净化塔 / 核心外壳（圆柱 UV） */
      coreBase: demo ? pbr('metal_plate', 2) : techMat(6, 1),
      coreBody: demo ? pbr('metal_plate', 2) : techMat(3, 1),
      pylonBody: demo ? pbr('metal_plate', 2) : techMat(2, 3),
      pylonBase: demo ? pbr('metal_plate', 2) : techMat(2, 0.5),
      paints: { police: paint('#dcdde0'), van: paint('#34414e'), truck: paint('#3c4632'), c0: paint('#4a1414'), c1: paint('#1a2634'), c2: paint('#262626') } as Record<string, THREE.Material>,
    }
  }, [demo])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const ph = Math.floor(t * 6) % 2
    sirenR.color.setRGB(ph ? 7 : 0.4, 0.2, 0.2)
    sirenB.color.setRGB(0.2, 0.6, ph ? 0.6 : 7)
    const k = 0.6 + 0.4 * Math.sin(shared.time.value * 2.6)
    pylonGlow.color.setRGB(2.4 * k + 0.3, 2 * k + 0.3, 3.4 * k + 0.4)
    const c = 0.75 + 0.25 * Math.sin(shared.time.value * 1.7)
    coreGlow.color.setRGB(5 * c, 0.4 * c, 0.3 * c)
  })
  const vehicle = (o: Obstacle, i: number) => {
    const along = o.hd > o.hw
    const Lh = (along ? o.hd : o.hw) * 2, W = (along ? o.hw : o.hd) * 2
    const big = o.kind === 'van' || o.kind === 'truck'
    const paint = mats.paints[o.kind === 'police' ? 'police' : o.kind === 'van' ? 'van' : o.kind === 'truck' ? 'truck' : 'c' + (i % 3)]
    return (
      <group key={i} position={[o.x, 0, o.z]} rotation-y={along ? 0 : Math.PI / 2}>
        <RoundedBox args={[W, 0.75, Lh]} radius={0.16} smoothness={3} position-y={0.6} material={paint} castShadow={!demo} receiveShadow={!demo} />
        {o.kind === 'truck' ? (
          <>
            <RoundedBox args={[W * 0.95, 1.2, Lh * 0.3]} radius={0.15} smoothness={2} position={[0, 1.45, Lh * 0.33]} material={paint} castShadow={!demo} />
            <mesh position={[0, 1.62, -Lh * 0.14]} material={mats.sand} castShadow={!demo}><boxGeometry args={[W * 0.98, 1.6, Lh * 0.62]} /></mesh>
          </>
        ) : (
          <RoundedBox args={[W * 0.88, big ? 1.3 : 0.6, Lh * (big ? 0.8 : 0.5)]} radius={big ? 0.18 : 0.22} smoothness={3}
            position={[0, big ? 1.35 : 1.15, big ? 0.3 : -0.2]} material={mats.glass} castShadow={!demo} />
        )}
        {o.kind === 'police' && (
          <>
            <mesh position={[-0.3, 1.45, -0.2]} material={sirenR}><boxGeometry args={[0.5, 0.14, 0.3]} /></mesh>
            <mesh position={[0.3, 1.45, -0.2]} material={sirenB}><boxGeometry args={[0.5, 0.14, 0.3]} /></mesh>
            <mesh position={[0, 0.66, 0]} material={mats.stripe}><boxGeometry args={[W + 0.01, 0.2, Lh * 0.5]} /></mesh>
          </>
        )}
        <mesh position={[-W * 0.35, 0.65, -Lh / 2 - 0.01]} material={tail}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
        <mesh position={[W * 0.35, 0.65, -Lh / 2 - 0.01]} material={tail}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
        <mesh position={[-W * 0.35, 0.65, Lh / 2 + 0.01]} material={head}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
        <mesh position={[W * 0.35, 0.65, Lh / 2 + 0.01]} material={head}><boxGeometry args={[0.3, 0.12, 0.02]} /></mesh>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b], k) => (
          <mesh key={k} position={[a * W * 0.46, 0.3, b * Lh * 0.32]} rotation-z={Math.PI / 2} material={mats.tire}><cylinderGeometry args={[0.32, 0.32, 0.22, 12]} /></mesh>
        ))}
      </group>
    )
  }
  return (
    <group>
      {A.obstacles.map((o, i) => {
        const sh = !demo
        switch (o.kind) {
          case 'barrier':
            return (
              <group key={i} position={[o.x, 0, o.z]}>
                <mesh position-y={0.5} material={mats.concrete} castShadow={sh} receiveShadow={sh}><boxGeometry args={[o.hw * 2, 1, o.hd * 2]} /></mesh>
                <mesh position-y={0.95} material={mats.hazard}><boxGeometry args={[o.hw * 2 + 0.02, 0.12, o.hd * 2 + 0.02]} /></mesh>
              </group>
            )
          case 'sandbag': {
            const along = o.hw > o.hd, len = (along ? o.hw : o.hd) * 2
            const n = Math.round(len / 0.9)
            return (
              <group key={i} position={[o.x, 0, o.z]} rotation-y={along ? 0 : Math.PI / 2}>
                {[0, 1, 2].flatMap((row) => Array.from({ length: n - (row % 2) }, (_, k) => (
                  <RoundedBox key={row + '-' + k} args={[0.86, 0.34, 0.95]} radius={0.12} smoothness={2} material={mats.sand}
                    position={[-len / 2 + 0.45 + k * 0.9 + (row % 2) * 0.45, 0.18 + row * 0.32, 0]} castShadow={sh} receiveShadow={sh} />
                )))}
              </group>
            )
          }
          case 'container':
            return (
              <group key={i} position={[o.x, 0, o.z]}>
                <mesh position-y={1.3} castShadow={sh} receiveShadow={sh} material={containerFaces(mats.containers[i % 3], o.hd > o.hw)}><boxGeometry args={[o.hw * 2, 2.6, o.hd * 2]} /></mesh>
                <mesh position-y={2.62} material={mats.metal}><boxGeometry args={[o.hw * 2 + 0.06, 0.06, o.hd * 2 + 0.06]} /></mesh>
              </group>
            )
          case 'crate':
            return <mesh key={i} position={[o.x, 1.1, o.z]} material={mats.crate} castShadow={sh} receiveShadow={sh}><boxGeometry args={[o.hw * 2, 2.2, o.hd * 2]} /></mesh>
          case 'pylon':
            return (
              <group key={i} position={[o.x, 0, o.z]}>
                <mesh position-y={0.4} material={mats.pylonBase} castShadow={sh} receiveShadow={sh}><boxGeometry args={[o.hw * 2 + 0.4, 0.8, o.hd * 2 + 0.4]} /></mesh>
                <mesh position-y={5} material={mats.pylonBody} castShadow={sh}><cylinderGeometry args={[0.7, 1.15, 9.2, 20]} /></mesh>
                {[2.4, 4.6, 6.8].map((y) => <mesh key={y} position-y={y} rotation-x={Math.PI / 2} material={pylonGlow}><torusGeometry args={[1.05 - y * 0.04, 0.09, 6, 24]} /></mesh>)}
                <mesh position-y={10} material={pylonGlow}><icosahedronGeometry args={[0.6, 1]} /></mesh>
              </group>
            )
          case 'core':
            return (
              <group key={i} position={[o.x, 0, o.z]}>
                <mesh position-y={1} material={mats.coreBase} castShadow={sh} receiveShadow={sh}><cylinderGeometry args={[o.hw * 1.15, o.hw * 1.3, 2, 40]} /></mesh>
                <mesh position-y={2.05} rotation-x={-Math.PI / 2} material={coreGlow}><ringGeometry args={[o.hw * 0.75, o.hw * 1.05, 32]} /></mesh>
                <mesh position-y={7} material={coreGlow}><cylinderGeometry args={[0.7, 0.9, 10, 12, 1, true]} /></mesh>
                <mesh position-y={4} material={mats.coreBody} castShadow={sh}><cylinderGeometry args={[o.hw * 0.55, o.hw * 0.75, 4, 32]} /></mesh>
              </group>
            )
          default:
            return vehicle(o, i)
        }
      })}
      {/* 出怪口外的封锁线 */}
      {L.gates.map((g, i) => {
        const offs: number[] = []
        for (let k = -g.half + 2; k <= g.half - 2 + 0.01; k += 4) offs.push(k)
        return (
          <group key={'blk' + i} position={[g.x - g.dx * 1, 0, g.z - g.dz * 1]} rotation-y={g.dx !== 0 ? Math.PI / 2 : 0}>
            {offs.map((k, j) => (
              <group key={k} position-x={k}>
                <mesh position-y={0.5} material={mats.concrete} castShadow={!demo} receiveShadow={!demo}><boxGeometry args={[3.6, 1, 0.8]} /></mesh>
                <mesh position-y={1.15} material={(j + i) % 2 === 0 ? sirenR : sirenB}><boxGeometry args={[0.25, 0.25, 0.25]} /></mesh>
              </group>
            ))}
          </group>
        )
      })}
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
function Neon({ L }: { L: Layout }) {
  const items = useMemo(() => L.signs.slice(0, 28).map((sg) => {
    const s = SIGNS[sg.k % SIGNS.length]
    const mat = applyCutaway(new THREE.MeshBasicMaterial({ map: neonTex(s.t, s.c, s.v), toneMapped: false, color: new THREE.Color(2.2, 2.2, 2.2) }))
    return { pos: [sg.x, s.v ? 8 + (sg.k % 3) * 2 : 5 + (sg.k % 2) * 6, sg.z] as [number, number, number], rot: sg.rot, mat, w: s.v ? 1.6 : 4.2, h: s.v ? 4.8 : 1.4 }
  }), [L])
  useEffect(() => () => items.forEach((it) => it.mat.dispose()), [items])
  return (
    <group>
      {items.map((it, i) => (
        <mesh key={i} position={it.pos} rotation-y={it.rot} material={it.mat}>
          <planeGeometry args={[it.w, it.h]} />
        </mesh>
      ))}
    </group>
  )
}

export function City({ level = 0, demo = false }: { level?: number; demo?: boolean }) {
  const A = ARENAS[Math.max(0, Math.min(ARENAS.length - 1, level))]
  const L = useMemo(() => buildLayout(A), [A])
  return (
    <group>
      <Ground L={L} A={A} demo={demo} level={level} />
      <Buildings L={L} A={A} demo={demo} />
      <Lamps L={L} demo={demo} />
      <Props A={A} L={L} demo={demo} />
      {A.theme.neon && <Neon L={L} />}
    </group>
  )
}
