// 修仙版三关的场景：镇魔台、藏锋坊、天枢台。布局、可走区、障碍物碰撞和出怪口全部来自 arena.ts 和 layout.ts，这里只负责长什么样。
//   楼栋 → 殿宇（halls.ts）    路缘 → 石栏杆      路灯 → 石灯笼      招牌 → 旌旗和匾额
//   警车 → 石狮  轿车 → 香炉   面包车 → 倒碑      隔离墩 → 断石栏    路障警灯 → 山门牌坊
//   沙袋 → 剑架  集装箱 → 货垛（第三关是倒碑）    军车 → 篷车        木箱 → 封印石匣
//   净化塔 → 镇魂钟楼          净化核心 → 灵炉和浑天仪
import { Suspense, use, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ARENAS, isWalkable, PYLONS, withArena, type ArenaDef, type ObstacleKind } from '../../game/arena'
import { world } from '../../game/world'
import { THEME } from '../../theme'
import { buildLayout, type Layout } from '../layout'
import { applyCutaway, shared } from '../materials'
import { Backdrop } from './Backdrop'
import { Ground } from './Ground'
import { buildHalls } from './halls'
import { ball, box, build } from './kit'
import { LOOKS, v3, type Look } from './looks'
import { armillary, bell, belfry, BELL_Y, cargo, furnace, ORB_Y, sealBox, swordRack, wagon } from './props'
import { canvasTex, Inst, makeStone, mat4, useModels, type Model, type ModelName } from './sceneKit'

/** 画布上要写的字。书法字体按字分包，先载好再画，否则会退回系统字体 */
const fonts = document.fonts.load('400 48px "Ma Shan Zheng"', THEME.signs.join('') + THEME.levels.map((l) => l.place).join('')).catch(() => [])

/** 用代码拼的障碍物，和 GLB 模型一样按名字取 */
const CODED = { rack: swordRack, cargo, wagon, seal: sealBox, belfry, furnace }
type PropName = ModelName | keyof typeof CODED
/** long = 模型的长边；stretch = 沿长边拉伸，对齐碰撞盒；tall = 会挡住玩家，要镂空 */
interface PropDef { model: PropName; long: 'x' | 'z'; stretch?: number; tall?: boolean }
const OBSTACLE: Record<ObstacleKind, PropDef> = {
  police: { model: 'lion', long: 'z' }, car: { model: 'censer', long: 'z' }, van: { model: 'stele', long: 'z' }, barrier: { model: 'railing', long: 'x' },
  sandbag: { model: 'rack', long: 'x' }, container: { model: 'cargo', long: 'z', tall: true }, truck: { model: 'wagon', long: 'z', tall: true },
  crate: { model: 'seal', long: 'z' }, pylon: { model: 'belfry', long: 'z', tall: true }, core: { model: 'furnace', long: 'z', tall: true },
}
/** 天枢台没有货垛，原来放集装箱的地方是倒碑 */
const STELE: PropDef = { model: 'stele', long: 'z', stretch: 3 / 2.8 }

// ───────── 旌旗、匾额的字 ─────────
const CELLS = 8
const FLAGS = ['#1d3f3d', '#262f52', '#4a2030', '#24413f', '#3a2a50', '#1c3a4a', '#4a3518', '#22363a']
/** 旗面 1.3 × 4.6 米，一格一面。模型的贴图坐标从上往下，所以不翻转 */
function flagAtlas(words: string[]) {
  const W = 256, H = 900
  const t = canvasTex(W * CELLS, H, (c) => {
    c.textAlign = 'center'; c.textBaseline = 'middle'
    for (let i = 0; i < CELLS; i++) {
      c.save(); c.translate(i * W, 0)
      const g = c.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, FLAGS[i]); g.addColorStop(1, '#101c20')
      c.fillStyle = g; c.fillRect(0, 0, W, H)
      c.strokeStyle = '#c9a24c'; c.lineWidth = 7; c.strokeRect(17, 40, W - 34, 640)
      c.lineWidth = 2.5; c.strokeRect(29, 52, W - 58, 616)
      c.fillStyle = '#f0dfae'
      const chars = [...words[i % words.length]], size = chars.length > 1 ? 196 : 224
      c.font = `400 ${size}px "Ma Shan Zheng", "KaiTi", serif`
      chars.forEach((ch, k) => c.fillText(ch, W / 2, 362 + (k - (chars.length - 1) / 2) * 236))
      // 旗尾的云水纹
      c.strokeStyle = 'rgba(201,162,76,.7)'; c.lineWidth = 4
      for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(32 + k * 64, 770 + r * 22, 30, Math.PI, 0); c.stroke() }
      c.restore()
    }
  })
  t.flipY = false
  return t
}
/** 匾额：黑底金字。最后一格是山门用的地名 */
function plaqueAtlas(words: string[], place: string) {
  const W = 512, H = 180
  const t = canvasTex(W, H * CELLS, (c) => {
    c.textAlign = 'center'; c.textBaseline = 'middle'
    for (let i = 0; i < CELLS; i++) {
      c.fillStyle = '#10201f'; c.fillRect(0, i * H, W, H)
      c.strokeStyle = 'rgba(201,162,76,.55)'; c.lineWidth = 3; c.strokeRect(12, i * H + 10, W - 24, H - 20)
      c.fillStyle = '#f2d58a'
      const text = [...(i === CELLS - 1 ? place : words[i % words.length])]
      c.font = '400 142px "Ma Shan Zheng", "KaiTi", serif'
      text.forEach((ch, k) => c.fillText(ch, W / 2 + (k - (text.length - 1) / 2) * 152, i * H + H / 2 + 6))
    }
  })
  t.flipY = false
  return t
}
/** 字面材质：按实例的 aCell 选格子；sway 时在顶点着色器里摆动，两层旗面用同一套位移，不会互相穿插 */
function makeFace(map: THREE.Texture, vertical: boolean, sway: boolean) {
  const m = new THREE.MeshStandardMaterial({ map, color: '#7d8a8a', roughness: 0.9 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell; uniform float uTime;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv.${vertical ? 'x' : 'y'} = (vMapUv.${vertical ? 'x' : 'y'} + aCell) / ${CELLS.toFixed(1)};`)
    if (sway) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
          float drop = clamp((6.13 - position.y) / 4.6, 0.0, 1.0); // 旗头固定，越往下摆幅越大
          float gust = 0.65 + 0.35 * sin(uTime * 0.43 + ph);
          transformed.z += (sin(uTime * 1.5 + ph - position.y * 1.15) * 0.26 + sin(uTime * 2.7 + ph * 1.7 + position.x * 2.2 - position.y * 2.1) * 0.07) * drop * gust;
          transformed.x += sin(uTime * 0.9 + ph) * 0.06 * drop * drop;
        }`)
    // 夜里也要认得出字
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;')
  }
  m.customProgramCacheKey = () => `face${vertical}${sway}`
  return applyCutaway(m)
}

// ───────── 地面光斑和接触阴影 ─────────
const makePool = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; gl_FragColor = vec4(vec3(1.0, 0.56, 0.24) * pow(1.0 - r, 2.2) * 0.34, 1.0); }',
})
/** 方形软阴影：实例缩放 = 占地的一半 + 1，外沿 1 米渐隐 */
const makeContact = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `varying vec2 vP; varying vec2 vH; void main(){ vH = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)); vP = position.xz * vH;
    gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: 'varying vec2 vP; varying vec2 vH; void main(){ float d = length(max(abs(vP) - (vH - 1.0), 0.0)); gl_FragColor = vec4(0.0, 0.004, 0.006, 0.6 * pow(clamp(1.0 - d, 0.0, 1.0), 1.6)); }',
})

/** 沿可走区边缘的石栏杆：一节 2.6 米左右，一根望柱加两道横栏。两头接到山门 */
const RAIL = 2.6
function railParts() {
  const s = '#6f7f82', l = '#94a3a3'
  return build([
    { g: box(0.3, 1.1, 0.3).translate(-0.5 * RAIL, 0.55, 0), color: s },
    { g: ball(0.2, 6, 5).translate(-0.5 * RAIL, 1.24, 0), color: l },
    { g: box(RAIL, 0.14, 0.2).translate(0, 0.86, 0), color: l },
    { g: box(RAIL, 0.4, 0.12).translate(0, 0.42, 0), color: s },
  ])
}
interface Run { x: number; z: number; len: number; nx: number; nz: number }
/** 路缘换算成栏杆段。布局里的路缘停在山门前 6 米，这里补到门柱旁边 */
function railRuns(A: ArenaDef, L: Layout): Run[] {
  return L.curbs.map((c) => {
    const alongX = c.w > c.d
    let a = (alongX ? c.x : c.z) - (alongX ? c.w : c.d) / 2, b = a + (alongX ? c.w : c.d)
    const nx = alongX ? 0 : isWalkable(c.x - 1.5, c.z) ? 1 : -1, nz = alongX ? (isWalkable(c.x, c.z - 1.5) ? 1 : -1) : 0
    for (const g of A.gates) {
      if (alongX !== (g.dx !== 0) || Math.abs(Math.abs(alongX ? c.z - g.z : c.x - g.x) - g.half) > 2) continue
      const end = alongX ? g.x : g.z
      if (Math.abs(b - end) < 8) b = end
      if (Math.abs(a - end) < 8) a = end
    }
    // 拐角处的望柱不能探进可走区，两端各自往里收
    const inside = (t: number) => alongX ? isWalkable(t, c.z - nz * 0.45) : isWalkable(c.x - nx * 0.45, t)
    if (inside(a - 0.3)) a += 0.35
    if (inside(b + 0.3)) b -= 0.35
    const mid = (a + b) / 2
    return { x: alongX ? mid : c.x, z: alongX ? c.z : mid, len: b - a, nx, nz }
  })
}

function useScene(A: ArenaDef, look: Look) {
  return useMemo(() => withArena(A, () => {
    // 原版后两关没有招牌，这里照样要旌旗。招牌不消耗随机数，打开以后楼栋布局不变
    const L = buildLayout({ ...A, theme: { ...A.theme, neon: true } }), H = buildHalls(A, L, look.outside)
    const white = new THREE.Color('#5a686b')

    // 石栏杆和下面的条石
    const rails: THREE.Matrix4[] = [], contact: THREE.Matrix4[] = []
    for (const r of railRuns(A, L)) {
      const n = Math.max(1, Math.round(r.len / RAIL)), k = r.len / n
      H.boxes.push(mat4(r.x, 0, r.z, 0, r.nx ? 1.6 : r.len, 0.22, r.nz ? 1.6 : r.len)); H.boxColors.push(white)
      for (let i = 0; i < n; i++) {
        const t = -r.len / 2 + (i + 0.5) * k
        // 路缘中心在边界外 0.8 米，栏杆往里收到 0.35 米
        rails.push(mat4(r.x - r.nx * 0.45 + (r.nx ? 0 : t), 0.2, r.z - r.nz * 0.45 + (r.nz ? 0 : t), r.nx ? Math.PI / 2 : 0, k / RAIL, 1, 1))
      }
    }

    // 石灯笼：原来的路灯立在可走区里（没有碰撞），石灯粗得多，挪到栏杆外的路缘上；光斑还在原处附近
    const lamps: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = []
    for (const [x, z] of L.lamps) {
      const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => !isWalkable(x + dx * 2.2, z + dz * 2.2)) ?? [0, 0]
      lamps.push(mat4(x + dir[0] * 2.45, 0.22, z + dir[1] * 2.45, 0, 1.05, 1.05, 1.05))
      pools.push(mat4(x + dir[0], 0.045, z + dir[1], 0, 6.5, 1, 6.5))
    }

    // 旌旗立在路缘和台基之间；匾额挂在正对场地的檐下
    const spaced = L.signs.filter((s, i) => !L.signs.slice(0, i).some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 7))
    const flags = (A === ARENAS[0] ? L.signs : spaced).map((s) => {
      const nx = Math.round(Math.sin(s.rot)), nz = Math.round(Math.cos(s.rot))
      return { m: mat4(s.x + nx * 0.55, 0.1, s.z + nz * 0.55, s.rot, 1, 1, 1), k: s.k % CELLS }
    })
    const plaques = H.fronts.map((f, i) => ({ m: mat4(f.x, f.y - 1.5, f.z, f.rot, 1.15, 1.15, 1.15), k: i % (CELLS - 1) }))

    const gates = A.gates.map((g) => mat4(g.x - g.dx * 1.2, 0, g.z - g.dz * 1.2, Math.atan2(g.dx, g.dz)))

    // 障碍物：模型底座和碰撞盒同尺寸，只转 90 度，不缩放
    const props = new Map<PropDef, THREE.Matrix4[]>()
    for (const o of A.obstacles) {
      const p = o.kind === 'container' && look.outside === 'clouds' ? STELE : OBSTACLE[o.kind]
      const alongZ = o.hd > o.hw
      const rot = p.long === 'x' ? (alongZ ? Math.PI / 2 : 0) : alongZ ? 0 : -Math.sign(o.x) * Math.PI / 2 // 石狮面朝场地中央
      const m = mat4(o.x, 0, o.z, rot, 1, 1, p.stretch ?? 1)
      props.get(p)?.push(m) ?? props.set(p, [m])
      contact.push(mat4(o.x, 0.02, o.z, 0, o.hw + 1, 1, o.hd + 1))
    }
    return { H, rails, lamps, pools, flags, plaques, gates, props, contact }
  }), [A, look])
}

function Structures({ A, look, level }: { A: ArenaDef; look: Look; level: number }) {
  use(fonts)
  const M = useModels(), S = useScene(A, look)
  const R = useMemo(() => {
    const signs = THEME.signs
    return {
      high: makeStone(true, look.stone), low: makeStone(false, look.stone),
      coded: Object.fromEntries(Object.entries(CODED).filter(([k]) => [...S.props.keys()].some((p) => p.model === k)).map(([k, f]) => [k, f()])) as Partial<Record<PropName, THREE.BufferGeometry>>,
      flag: makeFace(flagAtlas(signs.filter((_, i) => i % 2 === 0 || signs[i].length === 1)), true, true),
      plaque: makeFace(plaqueAtlas(signs.filter((s) => s.length === 2), THEME.levels[level].place), false, false),
      cube: build([{ g: box(1, 1, 1).translate(0, 0.5, 0), color: '#ffffff' }]),
      rail: railParts(), quad: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), pool: makePool(), contact: makeContact(),
    }
  }, [look, level, S])
  useEffect(() => () => { for (const m of [R.flag, R.plaque]) m.map?.dispose() }, [R])
  const { H } = S
  const roofs = useMemo(() => (look.roof ? H.roofs.map(() => new THREE.Color(...look.roof!)) : undefined), [H, look])
  const solid = (name: ModelName, list: THREE.Matrix4[] | undefined, mat: THREE.Material, chunk = false) =>
    list?.length ? <Inst key={name} geo={(M[name] as Model).solid} mat={mat} list={list} chunk={chunk} /> : null
  return (
    <group>
      <Inst geo={M.hall_roof.solid} mat={R.high} list={H.roofs} colors={roofs} chunk />
      {solid('hall_wall', H.walls, R.high, true)}
      {solid('hall_column', H.columns, R.high, true)}
      {solid('lantern', H.lanterns, R.high, true)}
      <Inst geo={R.cube} mat={R.high} list={H.boxes} colors={H.boxColors} chunk />
      <Inst geo={R.rail} mat={R.high} list={S.rails} chunk />
      {solid('stone_lantern', S.lamps, R.high, true)}
      {solid('gate', S.gates, R.high)}
      <Inst geo={M.gate.face!} mat={R.plaque} list={S.gates} cells={S.gates.map(() => CELLS - 1)} />
      {solid('plaque', S.plaques.map((p) => p.m), R.high)}
      <Inst geo={M.plaque.face!} mat={R.plaque} list={S.plaques.map((p) => p.m)} cells={S.plaques.map((p) => p.k)} />
      {solid('banner', S.flags.map((f) => f.m), R.high)}
      <Inst geo={M.banner.face!} mat={R.flag} list={S.flags.map((f) => f.m)} cells={S.flags.map((f) => f.k)} />
      {[...S.props].map(([p, list]) => <Inst key={p.model} geo={R.coded[p.model] ?? M[p.model as ModelName].solid} mat={p.tall ? R.high : R.low} list={list} />)}
      <Inst geo={R.quad} mat={R.contact} list={S.contact} order={-1} />
      <Inst geo={R.quad} mat={R.pool} list={S.pools} order={1} />
    </group>
  )
}

// ───────── 天枢台会动的部分：四口镇魂钟、炉上的浑天仪和灵柱 ─────────
const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color()
function Summit({ look }: { look: Look }) {
  const bells = useRef<THREE.InstancedMesh>(null!), rings = useRef<THREE.Group>(null!)
  const R = useMemo(() => ({
    mat: makeStone(true, look.stone), bell: bell(), rings: [2.5, 2.15, 1.8].map(armillary),
    orb: build([{ g: ball(0.5, 14, 10), color: '#eaf7c8', glow: 1.7 }]),
    // 灵柱：从炉口升上天，越高越淡。只加一点亮度，站在后面也看得清人
    beam: new THREE.CylinderGeometry(1.5, 1.2, 30, 20, 1, true).translate(0, 18.8, 0),
    beamMat: new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: shared.time },
      vertexShader: 'varying vec2 vU; varying float vF; void main(){ vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(normalize(normalMatrix * normal), normalize(mv.xyz))); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec2 vU; varying float vF; uniform float uTime;
        void main(){
          float s = 0.6 + 0.4 * sin(vU.x * 37.7 + vU.y * 9.0 - uTime * 1.4) * sin(vU.x * 12.57 - vU.y * 22.0 + uTime * 2.6);
          gl_FragColor = vec4(${v3(look.sigil.glow)} * s * vF * vF * pow(1.0 - vU.y, 1.6) * smoothstep(0.0, 0.03, vU.y) * 0.5, 1.0); }`,
    }),
  }), [look])
  const ringT = useMemo(() => new Float32Array(PYLONS.length).fill(9), []) // 每口钟敲响后过了多久
  useLayoutEffect(() => { PYLONS.forEach((_, i) => bells.current.setColorAt(i, _c.setScalar(1))) }, [])
  useFrame((_, rdt) => {
    const t = shared.time.value, dt = Math.min(rdt, 0.05)
    PYLONS.forEach(([x, z], i) => {
      // 冲击环刚从这口钟出来，就是敲响的那一刻
      for (const w of world.dwaves) if (w.active && w.x === x && w.z === z && w.r < 4) ringT[i] = Math.min(ringT[i], (w.r - 2) / w.speed)
      if (world.phase === 'playing') ringT[i] += dt
      if (ringT[i] > 2.6) ringT[i] = 9
      const k = Math.exp(-ringT[i] * 1.5)
      _e.set(Math.sin(ringT[i] * 7) * 0.3 * k + Math.sin(t * 0.8 + i) * 0.015, Math.atan2(-x, -z), 0, 'YXZ')
      bells.current.setMatrixAt(i, _m.compose(_p.set(x, BELL_Y, z), _q.setFromEuler(_e), _one))
      bells.current.setColorAt(i, _c.setScalar(1 + k * 3))
    })
    bells.current.instanceMatrix.needsUpdate = true
    if (bells.current.instanceColor) bells.current.instanceColor.needsUpdate = true
    const [a, b, c] = rings.current.children
    a.rotation.set(Math.PI / 2 + 0.4, t * 0.25, 0); b.rotation.set(t * 0.42, 0.7, 0.3); c.rotation.set(0.5, t * -0.6, t * 0.2)
    rings.current.position.y = ORB_Y + Math.sin(t * 0.9) * 0.12
  })
  return (
    <group>
      <instancedMesh ref={bells} args={[R.bell, R.mat, PYLONS.length]} frustumCulled={false} />
      <group ref={rings}>
        {R.rings.map((g, i) => <mesh key={i} geometry={g} material={R.mat} />)}
        <mesh geometry={R.orb} material={R.mat} />
      </group>
      <mesh geometry={R.beam} material={R.beamMat} renderOrder={5} />
    </group>
  )
}

export default function City({ level = 0 }: { level?: number }) {
  const k = ARENAS[level] ? level : 0, A = ARENAS[k], look = LOOKS[k]
  return (
    <group>
      <Ground A={A} look={look} level={k} />
      <Backdrop A={A} look={look} />
      {/* 模型没到之前先有地面和远山，不挡住角色 */}
      <Suspense fallback={null}><Structures A={A} look={look} level={k} /></Suspense>
      {A.obstacles.some((o) => o.kind === 'core') && <Summit look={look} />}
    </group>
  )
}
