import { Component, lazy, Suspense, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Environment, PerformanceMonitor } from '@react-three/drei'
import { Bloom, ChromaticAberration, EffectComposer, N8AO, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode, type ChromaticAberrationEffect } from 'postprocessing'
import * as THREE from 'three'
import { world, step, inMenu } from '../game/world'
import { endFrame, input } from '../game/input'
import { fxClock, Q } from '../game/fx'
import { store } from '../game/store'
import { LEVELS } from '../game/config'
import { clamp, damp } from '../game/math'
import { shared } from './materials'
import { HDRI_URL } from './realMaterials'
import { City } from './City'
import { Player } from './Player'
import { Enemies } from './Enemies'
import { Boss } from './Boss'
import { Blood } from './Blood'
import { Effects } from './Effects'
import { WorldOverlay } from './WorldOverlay'
import { Weather } from './Weather'
// Demo 模式：第一版的风格化渲染层（玩法逻辑与写实版共用）
import { City as CityV1 } from './v1/City'
import { Player as PlayerV1 } from './v1/Player'
import { Enemies as EnemiesV1 } from './v1/Enemies'
import { Boss as BossV1 } from './v1/Boss'
import { Blood as BloodV1 } from './v1/Blood'
import { THEME } from '../theme'
import { TOUCH } from '../device'
import { touchAim } from '../game/touchAim'

// 主题可以逐个替换风格化渲染层的部件，没写的沿用 v1
const R = THEME.render
const CityS = R.City ? lazy(R.City) : CityV1
const BloodS = R.Blood ? lazy(R.Blood) : BloodV1
const EnemiesS = R.Enemies ? lazy(R.Enemies) : EnemiesV1
const PlayerS = R.Player ? lazy(R.Player) : PlayerV1
const BossS = R.Boss ? lazy(R.Boss) : BossV1
const WeatherS = R.Weather ? lazy(R.Weather) : Weather

const DBG = new URLSearchParams(location.search)
const off = (k: string) => DBG.has('no' + k)
const NEAR = DBG.has('near') ? 0.32 : 1 // 调试：?near 拉近镜头看模型细节
const ray = new THREE.Raycaster()
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1)
const hitP = new THREE.Vector3()
const ndc = new THREE.Vector2()
const camTarget = new THREE.Vector3()
const look = new THREE.Vector3()

function GameLoop() {
  const camera = useThree((s) => s.camera)
  const cur = useRef({ look: new THREE.Vector3(0, 1, 0), init: false })
  useFrame((_, rdt) => {
    const dt = Math.min(rdt, 0.1)
    // 1) 鼠标射线 → 地面瞄准点
    if (TOUCH) touchAim()
    else if (input.hasMouse) {
      ndc.set(input.ndcX, input.ndcY)
      ray.setFromCamera(ndc, camera)
      if (ray.ray.intersectPlane(plane, hitP)) { world.aimX = hitP.x; world.aimZ = hitP.z }
    }
    // 2) 模拟
    step(dt)
    endFrame()
    shared.time.value = world.realTime
    shared.fxTime.value = fxClock.time

    // 3) 相机
    const p = world.player
    const c = cur.current
    if (inMenu()) {
      const a = world.realTime * 0.06, MENU = THEME.menuCam[store.get().level]
      camTarget.set(Math.sin(a) * MENU.r, MENU.y, Math.cos(a) * MENU.r)
      look.set(0, MENU.look, 0)
      camera.position.lerp(camTarget, c.init ? 1 - Math.exp(-2 * dt) : 1)
      c.look.lerp(look, 1 - Math.exp(-2 * dt))
      c.init = true
    } else {
      const s = p.size
      const boss = world.boss.active ? 5 : 0
      let dist = 17 + s * 4.5 + boss - world.zoomPunch * 3
      if (p.devourT >= 0) dist *= p.devourBoss ? 0.8 : 0.85
      dist *= NEAR
      if (TOUCH && !boss) dist *= 0.86 // 手机屏幕小，镜头拉近一点；首领太高，不拉近
      const lx = clamp((world.aimX - p.x) * 0.18, -5, 5)
      const lz = clamp((world.aimZ - p.z) * 0.18, -4.5, 4.5)
      look.set(p.x + lx, 1 + s * 0.4, p.z + lz)
      camTarget.set(look.x, look.y + dist * 1.15, look.z + dist * 0.78)
      const k = 1 - Math.exp(-7 * dt)
      camera.position.lerp(camTarget, k)
      c.look.lerp(look, 1 - Math.exp(-10 * dt))
    }
    // 屏幕震动
    const tr = world.shake * world.shake
    const t = world.realTime
    camera.position.x += Math.sin(t * 61.3) * tr * 0.9
    camera.position.y += Math.sin(t * 47.1 + 1.3) * tr * 0.6
    camera.position.z += Math.sin(t * 53.7 + 2.1) * tr * 0.9
    camera.position.x += world.kickX; camera.position.z += world.kickZ
    look.copy(c.look); look.x += world.kickX * 0.6; look.z += world.kickZ * 0.6
    camera.lookAt(look)
    shared.camPos.value.copy(camera.position)
    // 遮挡镂空：菜单里关闭；局内围绕玩家，体型越大、镜头越远，圆越大
    if (inMenu()) shared.focus.value.w = 0
    else shared.focus.value.set(p.x, 1 + p.size * 0.6, p.z, 5.5 + p.size * 1.6)
  }, -2)
  return null
}

// 主光（月光/城市天光）：带阴影，阴影相机跟随玩家，只覆盖镜头附近
const SUN_OFF = new THREE.Vector3(-22, 40, 16)
function MoonLight({ color, shadows }: { color: string; shadows: boolean }) {
  const ref = useRef<THREE.DirectionalLight>(null!)
  useEffect(() => {
    const l = ref.current
    const c = l.shadow.camera
    c.left = -34; c.right = 34; c.top = 34; c.bottom = -34; c.near = 5; c.far = 110
    c.updateProjectionMatrix()
    l.shadow.mapSize.set(2048, 2048)
    l.shadow.bias = -0.0004
    l.shadow.normalBias = 0.04
  }, [])
  useFrame((st) => {
    const l = ref.current
    const p = inMenu() ? { x: 0, z: 0 } : world.player
    // 对齐阴影贴图像素，防止移动时阴影边缘闪烁
    const snap = 68 / 2048
    const x = Math.round(p.x / snap) * snap, z = Math.round(p.z / snap) * snap
    l.position.set(x + SUN_OFF.x, SUN_OFF.y, z + SUN_OFF.z)
    l.target.position.set(x, 0, z)
    l.target.updateMatrixWorld()
    if (st.gl.shadowMap.enabled !== shadows) st.gl.shadowMap.enabled = shadows
  })
  return <directionalLight ref={ref} color={color} intensity={0.75} castShadow={shadows} />
}

function PostFX({ demo }: { demo: boolean }) {
  const ca = useRef<ChromaticAberrationEffect>(null!)
  const st = useRef({ v: 0, lastHurt: 0 })
  useFrame((_, rdt) => {
    if (!ca.current) return
    const s = st.current
    const hp = store.get().hurtPulse
    if (hp !== s.lastHurt) { s.lastHurt = hp; s.v = 1 }
    s.v = damp(s.v, 0, 5, rdt)
    const k = 0.0006 + world.shake * 0.004 + s.v * 0.006 + (world.player.devourT >= 0 ? 0.003 : 0)
    ca.current.offset.set(k, k * 0.6)
  })
  const offset = useMemo(() => new THREE.Vector2(0.0006, 0.0004), [])
  return (
    demo ? (
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <Bloom mipmapBlur intensity={1.05} luminanceThreshold={0.9} luminanceSmoothing={0.25} radius={0.72} />
        <ChromaticAberration ref={ca} offset={offset} radialModulation modulationOffset={0.25} blendFunction={BlendFunction.NORMAL} />
        <Vignette darkness={0.5} offset={0.28} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    ) : (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO aoRadius={1.6} intensity={2.2} distanceFalloff={0.6} quality="performance" halfRes />
      <SMAA />
      <Bloom mipmapBlur intensity={0.7} luminanceThreshold={1.0} luminanceSmoothing={0.3} radius={0.65} />
      <ChromaticAberration ref={ca} offset={offset} radialModulation modulationOffset={0.25} blendFunction={BlendFunction.NORMAL} />
      <Vignette darkness={0.55} offset={0.25} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Noise premultiply opacity={0.35} />
    </EffectComposer>
    )
  )
}

export function Scene() {
  const quality = useQuality()
  const style = useSyncExternalStore(store.subscribe, () => store.get().style)
  const demo = style === 'demo'
  const level = useSyncExternalStore(store.subscribe, () => store.get().level)
  const A = LEVELS[level].atmos
  const setDpr = useThree((s) => s.setDpr)
  const curDpr = useThree((s) => s.viewport.dpr)
  useEffect(() => {
    Q.high = quality === 'high'
    // 手机屏幕的 CSS 像素少，倍率要给高一点才不糊
    const cap = quality === 'high' ? (TOUCH ? 2 : 1.5) : TOUCH ? 1.25 : 1
    setDpr(Math.min(window.devicePixelRatio, cap) * (quality === 'high' || TOUCH ? 1 : 0.85))
    // 窗口尺寸变化（手机转屏）时 Canvas 会把倍率改回默认值，所以跟着 curDpr 再设一次
  }, [quality, setDpr, curDpr])
  return (
    <>
      {!off('perf') && <PerformanceMonitor
        bounds={() => [34, 75]}
        flipflops={3}
        onDecline={() => { if (store.get().quality === 'high') store.set({ quality: 'low' }) }}
      />}
      <color attach="background" args={[A.bg]} />
      <fogExp2 attach="fog" args={[A.fog, A.fogD]} key={A.fog} />
      {demo ? (
        <>
          <hemisphereLight args={[A.sky, A.ground, A.light.sky]} key={'d' + A.sky} />
          <directionalLight color={A.key} intensity={A.light.key} position={[-30, 50, 25]} />
          <directionalLight color={A.rim} intensity={A.light.rim} position={[30, 20, -40]} />
          <ambientLight intensity={A.light.ambient} />
        </>
      ) : (
        <>
          <Suspense fallback={null}>
            <Environment files={HDRI_URL} environmentIntensity={0.3} environmentRotation={[0, 0.9, 0]} />
          </Suspense>
          <hemisphereLight args={[A.sky, A.ground, 0.22]} key={A.sky} />
          <MoonLight color={A.key} shadows={quality === 'high'} />
          <directionalLight color={A.rim} intensity={0.45} position={[30, 20, -40]} />
        </>
      )}
      <GameLoop />
      {demo ? (
        // 每个部件各用一个 Suspense：共用的话，任何一个还没载入都会让其他部件算好的贴图和几何体作废重算
        <>
          {!off('city') && <Suspense fallback={null}><CityS level={level} key={'c' + level} /></Suspense>}
          {!off('blood') && <Suspense fallback={null}><BloodS /></Suspense>}
          <Suspense fallback={null}><EnemiesS /></Suspense>
          <Suspense fallback={null}><PlayerS /></Suspense>
          <Suspense fallback={null}><BossS /></Suspense>
        </>
      ) : (
        <>
          {!off('city') && <City level={level} key={'c' + level} />}
          {!off('blood') && <Blood />}
          <Suspense fallback={null}><Enemies /></Suspense>
          <Suspense fallback={null}><Player /></Suspense>
          {/* Boss 素材加载失败时退回方块机甲 */}
          <AssetBoundary fallback={<BossV1 />}><Suspense fallback={null}><Boss /></Suspense></AssetBoundary>
        </>
      )}
      {!off('fx') && <Effects />}
      {!off('weather') && <Suspense fallback={null}><WeatherS kind={LEVELS[level].arena.theme.weather} /></Suspense>}
      <WorldOverlay />
      {quality === 'high' && !off('post') && <PostFX demo={demo} key={style} />}
    </>
  )
}

class AssetBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.warn('[asset] 载入失败，使用备用模型', e) }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function useQuality() {
  return useSyncExternalStore(store.subscribe, () => store.get().quality)
}
