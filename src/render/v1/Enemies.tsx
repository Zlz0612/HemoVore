// 敌人：每个身体部位一个 InstancedMesh，所有敌人 + 尸体共享 → 每部位 1 次 draw call
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ENEMIES } from '../../game/config'
import { world, type Enemy } from '../../game/world'

const CAP = 64 + 48
const _base = new THREE.Matrix4()
const _local = new THREE.Matrix4()
const _tmp = new THREE.Matrix4()
const _out = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _c = new THREE.Color()
const DEAD = new THREE.Color(0.16, 0.012, 0.012)

type PartKey = 'torso' | 'head' | 'visor' | 'armL' | 'armR' | 'legL' | 'legR' | 'gun' | 'pack'
interface Pose { torsoPitch: number; armL: number; armR: number; armLz: number; armRz: number; legL: number; legR: number; headPitch: number; weaponComp: number }

const GEOS: Record<PartKey, () => THREE.BufferGeometry> = {
  torso: () => new THREE.BoxGeometry(0.56, 0.7, 0.34),
  head: () => new THREE.BoxGeometry(0.34, 0.36, 0.36),
  visor: () => new THREE.BoxGeometry(0.3, 0.075, 0.05),
  armL: () => new THREE.BoxGeometry(0.17, 0.66, 0.17).translate(0, -0.33, 0),
  armR: () => new THREE.BoxGeometry(0.17, 0.66, 0.17).translate(0, -0.33, 0),
  legL: () => new THREE.BoxGeometry(0.21, 0.82, 0.23).translate(0, -0.41, 0),
  legR: () => new THREE.BoxGeometry(0.21, 0.82, 0.23).translate(0, -0.41, 0),
  gun: () => new THREE.BoxGeometry(0.1, 0.14, 0.8).translate(0, 0, 0.28),
  pack: () => new THREE.BoxGeometry(0.46, 0.5, 0.18),
}

function poseFor(e: Enemy, t: number, out: Pose) {
  const walkAmp = Math.min(1, e.moveSpd / 3.5)
  const w = Math.sin(e.walk * 2.2)
  out.torsoPitch = 0.08 * walkAmp; out.headPitch = 0; out.armLz = 0.08; out.armRz = -0.08
  out.legL = w * 0.75 * walkAmp; out.legR = -w * 0.75 * walkAmp
  out.armL = -w * 0.6 * walkAmp; out.armR = w * 0.6 * walkAmp
  out.weaponComp = 0.3
  const ranged = e.type === 'gunner' || e.type === 'hunter'
  if (ranged) { out.armR = -1.45; out.armL = -1.25; out.armLz = -0.4; out.weaponComp = 1 }
  switch (e.state) {
    case 'windup':
      if (e.type === 'thug') { out.armR = 2.6 * e.attackAnim; out.torsoPitch = -0.15 * e.attackAnim }
      if (e.type === 'brute') { out.armR = out.armL = 2.9 * e.attackAnim; out.torsoPitch = -0.25 * e.attackAnim }
      if (ranged) { out.armR = -1.57; out.armL = -1.4 }
      break
    case 'recover':
      if (e.type === 'thug' && e.t > 0.25) out.armR = -1.3
      if (e.type === 'brute' && e.t > 0.4) { out.armR = out.armL = -1.0; out.torsoPitch = 0.45 }
      break
    case 'chargeWind': out.torsoPitch = 0.5 * e.attackAnim; out.armL = out.armR = 0.6; break
    case 'charge': out.torsoPitch = 0.6; out.armL = out.armR = 0.9; out.legL = w * 1.2; out.legR = -w * 1.2; break
    case 'stagger': out.torsoPitch = -0.35; out.headPitch = -0.4; out.armL = 0.6; out.armR = 0.5; out.armLz = 0.6; out.armRz = -0.6; break
    case 'stun': out.torsoPitch = 0.4 + Math.sin(t * 6) * 0.1; out.headPitch = 0.5; out.armL = out.armR = 0.2; break
    case 'grabbed': {
      const f = Math.sin(t * 34 + e.id)
      out.armL = -2 + f * 0.8; out.armR = -2 - f * 0.8; out.legL = f * 0.9; out.legR = -f * 0.9; out.armLz = 0.5; out.armRz = -0.5; out.headPitch = -0.6; out.torsoPitch = -0.3
      break
    }
    case 'drop': out.armL = out.armR = -2.5; out.armLz = 0.8; out.armRz = -0.8; out.legL = 0.5; out.legR = -0.3; break
    case 'dodge': out.torsoPitch = -0.3; break
  }
}

const CORPSE_POSE: Pose = { torsoPitch: 0, armL: -2.6, armR: -2.2, armLz: 0.6, armRz: -0.5, legL: 0.25, legR: -0.2, headPitch: 0.4, weaponComp: 0 }

export function Enemies() {
  const refs = useRef<Partial<Record<PartKey, THREE.InstancedMesh>>>({})
  const geos = useMemo(() => Object.fromEntries((Object.keys(GEOS) as PartKey[]).map((k) => [k, GEOS[k]()])) as Record<PartKey, THREE.BufferGeometry>, [])
  const mats = useMemo(() => ({
    body: (() => {
      // 轮廓光：让小怪在暗色街道上清晰可辨
      const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.15 })
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.2);
          totalEmissiveRadiance += diffuseColor.rgb * 0.18 + (diffuseColor.rgb * 1.1 + vec3(0.08, 0.1, 0.16)) * rim;`)
      }
      return m
    })(),
    visor: new THREE.MeshBasicMaterial({ toneMapped: false }),
  }), [])
  const pose = useMemo<Pose>(() => ({ ...CORPSE_POSE }), [])

  useFrame(() => {
    const r = refs.current as Record<PartKey, THREE.InstancedMesh>
    let n = 0
    const t = world.time

    const emit = (key: PartKey, pivot: [number, number, number], rotX: number, rotZ: number, scl: [number, number, number], col: THREE.Color, child?: (m: THREE.Matrix4) => void) => {
      _e.set(rotX, 0, rotZ)
      _q.setFromEuler(_e)
      _local.compose(_p.set(pivot[0], pivot[1], pivot[2]), _q, _s.set(scl[0], scl[1], scl[2]))
      _out.multiplyMatrices(_base, _local)
      if (child) child(_out)
      r[key].setMatrixAt(n, _out)
      r[key].setColorAt(n, col)
    }

    const draw = (type: Enemy['type'], ps: Pose, flash: number, dead: boolean, weaponOn: boolean) => {
      const def = ENEMIES[type]
      const tw = def.torsoW
      const [br, bg, bb] = def.body
      const fl = flash > 0 ? 1 : 0
      const tint = (k: number) => {
        _c.setRGB(br * k, bg * k, bb * k)
        if (dead) _c.lerp(DEAD, 0.45)
        if (fl) _c.setRGB(_c.r + 1.1, _c.g + 0.12, _c.b + 0.12)
        return _c
      }
      // 躯干
      emit('torso', [0, 1.15, 0], ps.torsoPitch, 0, [tw, 1, 1], tint(1))
      // 头部跟随躯干前倾
      const lean = ps.torsoPitch
      const hy = 1.15 + Math.cos(lean) * 0.53, hz = Math.sin(lean) * 0.53
      emit('head', [0, hy, hz], lean + ps.headPitch, 0, [1, 1, 1], tint(0.75))
      const ax = def.accent
      _c.setRGB(ax[0], ax[1], ax[2])
      if (dead) _c.multiplyScalar(0.06)
      emit('visor', [0, hy + 0.03 * Math.cos(lean + ps.headPitch), hz + 0.18], lean + ps.headPitch, 0, [1, 1, 1], _c)
      const sh = 1.15 + Math.cos(lean) * 0.31, sz = Math.sin(lean) * 0.31
      emit('armL', [-0.37 * tw, sh, sz], ps.armL, ps.armLz, [1.05 * (type === 'brute' ? 1.35 : 1), 1, 1.05 * (type === 'brute' ? 1.35 : 1)], tint(0.95))
      emit('armR', [0.37 * tw, sh, sz], ps.armR, ps.armRz, [1.05 * (type === 'brute' ? 1.35 : 1), 1, 1.05 * (type === 'brute' ? 1.35 : 1)], tint(0.95))
      emit('legL', [-0.15 * tw, 0.82, 0], ps.legL, 0, [1, 1, 1], tint(0.6))
      emit('legR', [0.15 * tw, 0.82, 0], ps.legR, 0, [1, 1, 1], tint(0.6))
      emit('pack', [0, 1.2, -0.25], ps.torsoPitch, 0, type === 'brute' ? [1.4, 1.2, 1.6] : type === 'thug' ? [0, 0, 0] : [0.8, 0.8, 0.8], tint(0.5))
      // 武器：挂在右手，部分抵消手臂旋转
      const wscale: [number, number, number] = !weaponOn ? [0, 0, 0] : type === 'brute' ? [3.2, 2.6, 1.5] : type === 'thug' ? [0.6, 0.5, 0.9] : [1, 1, 1]
      _c.setRGB(0.03, 0.03, 0.035)
      if (fl) _c.setRGB(2, 0.6, 0.6)
      emit('gun', [0.37 * tw, sh, sz], ps.armR, ps.armRz, [1, 1, 1], _c, (m) => {
        _tmp.makeTranslation(0, -0.62, 0)
        m.multiply(_tmp)
        _tmp.makeRotationX(-ps.armR * ps.weaponComp)
        m.multiply(_tmp)
        _tmp.makeScale(wscale[0], wscale[1], wscale[2])
        m.multiply(_tmp)
      })
      n++
    }

    for (const e of world.enemies) {
      if (!e.active || n >= CAP) continue
      poseFor(e, t, pose)
      const s = e.def.scale
      const wob = e.state === 'stun' ? Math.sin(t * 9) * 0.15 : 0
      _e.set(0, e.yaw + wob, 0)
      _q.setFromEuler(_e)
      _base.compose(_p.set(e.x, e.y, e.z), _q, _s.set(s, s, s))
      draw(e.type, pose, e.flash, false, true)
    }
    for (const c of world.corpses) {
      if (!c.active || n >= CAP) continue
      const s = c.scale
      _e.set(c.pitch, c.yaw, 0, 'YXZ')
      _q.setFromEuler(_e)
      const lift = (-c.pitch / (Math.PI / 2)) * 0.17 * s
      _base.compose(_p.set(c.x, c.y + lift, c.z), _q, _s.set(s, s, s))
      draw(c.type, CORPSE_POSE, 0, true, false)
    }
    for (const k of Object.keys(r) as PartKey[]) {
      const m = r[k]
      m.count = n
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }, -1)

  return (
    <>
      {(Object.keys(GEOS) as PartKey[]).map((k) => (
        <instancedMesh
          key={k}
          ref={(m) => { if (m) refs.current[k] = m }}
          args={[geos[k], k === 'visor' ? mats.visor : mats.body, CAP]}
          frustumCulled={false}
        />
      ))}
    </>
  )
}
