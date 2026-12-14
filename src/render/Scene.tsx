import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import { Bloom, ChromaticAberration, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode, type ChromaticAberrationEffect } from 'postprocessing'
import * as THREE from 'three'
import { world, step } from '../game/world'
import { endFrame, input } from '../game/input'
import { fxClock, Q } from '../game/fx'
import { store } from '../game/store'
import { LEVELS } from '../game/config'
import { clamp, damp } from '../game/math'
import { shared } from './materials'
import { City } from './City'
import { Player } from './Player'
import { Enemies } from './Enemies'
import { Boss } from './Boss'
import { Blood } from './Blood'
import { Effects } from './Effects'
import { WorldOverlay } from './WorldOverlay'

const DBG = new URLSearchParams(location.search)
const off = (k: string) => DBG.has('no' + k)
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
    if (input.hasMouse) {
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
    if (world.phase === 'title') {
      const a = world.realTime * 0.06
      camTarget.set(Math.sin(a) * 46, 26, Math.cos(a) * 46)
      look.set(0, 2, 0)
      camera.position.lerp(camTarget, c.init ? 1 - Math.exp(-2 * dt) : 1)
      c.look.lerp(look, 1 - Math.exp(-2 * dt))
      c.init = true
    } else {
      const s = p.size
      const boss = world.boss.active ? 5 : 0
      let dist = 17 + s * 4.5 + boss - world.zoomPunch * 3
      if (p.devourT >= 0) dist *= p.devourBoss ? 0.8 : 0.85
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
  }, -2)
  return null
}

function PostFX() {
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
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom mipmapBlur intensity={1.05} luminanceThreshold={0.9} luminanceSmoothing={0.25} radius={0.72} />
      <ChromaticAberration ref={ca} offset={offset} radialModulation modulationOffset={0.25} blendFunction={BlendFunction.NORMAL} />
      <Vignette darkness={0.5} offset={0.28} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  )
}

export function Scene() {
  const quality = useQuality()
  const A = LEVELS[useSyncExternalStore(store.subscribe, () => store.get().level)].atmos
  const setDpr = useThree((s) => s.setDpr)
  useEffect(() => {
    Q.high = quality === 'high'
    setDpr(quality === 'high' ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 1) * 0.85)
  }, [quality, setDpr])
  return (
    <>
      {!off('perf') && <PerformanceMonitor
        bounds={() => [34, 75]}
        flipflops={3}
        onDecline={() => { if (store.get().quality === 'high') store.set({ quality: 'low' }) }}
      />}
      <color attach="background" args={[A.bg]} />
      <fogExp2 attach="fog" args={[A.fog, A.fogD]} key={A.fog} />
      <hemisphereLight args={[A.sky, A.ground, 4.4]} key={A.sky} />
      <directionalLight color={A.key} intensity={4.2} position={[-30, 50, 25]} />
      <directionalLight color={A.rim} intensity={0.9} position={[30, 20, -40]} />
      <ambientLight intensity={0.65} />
      <GameLoop />
      {!off('city') && <City />}
      {!off('blood') && <Blood />}
      {!off('fx') && <Effects />}
      <Enemies />
      <Player />
      <Boss />
      <WorldOverlay />
      {quality === 'high' && !off('post') && <PostFX />}
    </>
  )
}

function useQuality() {
  return useSyncExternalStore(store.subscribe, () => store.get().quality)
}
