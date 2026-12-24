// 纯视觉特效数据：全部使用预分配的 TypedArray / 环形缓冲，运行期零分配，避免 GC 卡顿
import { rand, TAU } from './math'

export const Q = { high: true } // 画质（由 PerformanceMonitor 调整）

// ─────────── 血滴（实例化网格，沿速度方向拉伸） ───────────
export const MAX_DROPS = 2600
export const drops = {
  alive: new Uint8Array(MAX_DROPS),
  mode: new Uint8Array(MAX_DROPS), // 0 抛射 1 被吸向玩家
  px: new Float32Array(MAX_DROPS), py: new Float32Array(MAX_DROPS), pz: new Float32Array(MAX_DROPS),
  vx: new Float32Array(MAX_DROPS), vy: new Float32Array(MAX_DROPS), vz: new Float32Array(MAX_DROPS),
  life: new Float32Array(MAX_DROPS), size: new Float32Array(MAX_DROPS),
  cursor: 0,
}

// ─────────── 地面血迹贴花 ───────────
// 前 POOL_SLOTS 个槽位留给“血泊”（可被吸收的玩法实体），其余为环形缓冲的飞溅血迹
export const POOL_SLOTS = 64
export const MAX_DECALS = 1600
export const decals = {
  x: new Float32Array(MAX_DECALS), z: new Float32Array(MAX_DECALS),
  rot: new Float32Array(MAX_DECALS), size: new Float32Array(MAX_DECALS),
  birth: new Float32Array(MAX_DECALS).fill(-999), seed: new Float32Array(MAX_DECALS),
  drained: new Uint8Array(MAX_DECALS),
  alpha: new Float32Array(MAX_DECALS), stretch: new Float32Array(MAX_DECALS).fill(1),
  cursor: POOL_SLOTS,
  dirtyMin: Infinity, dirtyMax: -1,
}
function markDecal(i: number) {
  if (i < decals.dirtyMin) decals.dirtyMin = i
  if (i > decals.dirtyMax) decals.dirtyMax = i
}

export interface BloodPool { active: boolean; x: number; z: number; amount: number; max: number; size: number; slot: number; delay: number }
export const pools: BloodPool[] = Array.from({ length: POOL_SLOTS }, (_, i) => ({ active: false, x: 0, z: 0, amount: 0, max: 1, size: 1, slot: i, delay: 0 }))
let poolCursor = 0

// ─────────── 血雾（普通混合点精灵） / 辉光火花（加色混合点精灵） ───────────
export const MAX_MIST = 600
export const mist = {
  px: new Float32Array(MAX_MIST), py: new Float32Array(MAX_MIST), pz: new Float32Array(MAX_MIST),
  vx: new Float32Array(MAX_MIST), vy: new Float32Array(MAX_MIST), vz: new Float32Array(MAX_MIST),
  life: new Float32Array(MAX_MIST), max: new Float32Array(MAX_MIST), size: new Float32Array(MAX_MIST),
  dust: new Uint8Array(MAX_MIST), // 1 = 敌人扬起的烟尘（只影响颜色，由渲染层决定用不用）
  cursor: 0,
}
export const MAX_GLOW = 900
export const glow = {
  px: new Float32Array(MAX_GLOW), py: new Float32Array(MAX_GLOW), pz: new Float32Array(MAX_GLOW),
  vx: new Float32Array(MAX_GLOW), vy: new Float32Array(MAX_GLOW), vz: new Float32Array(MAX_GLOW),
  life: new Float32Array(MAX_GLOW), max: new Float32Array(MAX_GLOW), size: new Float32Array(MAX_GLOW),
  r: new Float32Array(MAX_GLOW), g: new Float32Array(MAX_GLOW), b: new Float32Array(MAX_GLOW),
  grav: new Float32Array(MAX_GLOW),
  cursor: 0,
}

// ─────────── 刀光 / 冲击波 / 血棘 ───────────
export interface Slash { active: boolean; x: number; y: number; z: number; yaw: number; arc: number; radius: number; t: number; dur: number; dir: number; r: number; g: number; b: number; width: number; tilt: number }
export const slashes: Slash[] = Array.from({ length: 16 }, () => ({ active: false, x: 0, y: 0, z: 0, yaw: 0, arc: 1, radius: 1, t: 0, dur: 0.2, dir: 1, r: 1, g: 0, b: 0, width: 0.4, tilt: 0 }))
let slashCursor = 0

export interface Wave { active: boolean; x: number; z: number; r: number; maxR: number; t: number; dur: number; r0: number; g0: number; b0: number; thick: number }
export const waves: Wave[] = Array.from({ length: 24 }, () => ({ active: false, x: 0, z: 0, r: 0, maxR: 1, t: 0, dur: 0.5, r0: 1, g0: 0, b0: 0, thick: 1 }))
let waveCursor = 0

export interface Spike { active: boolean; x: number; z: number; t: number; dur: number; h: number; tx: number; tz: number; delay: number; /** 大招刺出的（只给渲染用） */ ult: boolean }
export const spikes: Spike[] = Array.from({ length: 220 }, () => ({ active: false, x: 0, z: 0, t: 0, dur: 0.6, h: 2, tx: 0, tz: 0, delay: 0, ult: false }))
let spikeCursor = 0

/** 最近一次大招：圆心、半径、玩家体型、放出后经过的时间。只给渲染用，id 每放一次加一 */
export const ult = { active: false, id: 0, x: 0, z: 0, r: 0, size: 1, t: 0 }
const ULT_LIFE = 2.5
export function addUlt(x: number, z: number, r: number, size: number) {
  ult.active = true; ult.id++; ult.x = x; ult.z = z; ult.r = r; ult.size = size; ult.t = 0
}

export const fxClock = { time: 0 }

// ═════════════════════ 发射函数 ═════════════════════
function emitDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, mode = 0) {
  const i = drops.cursor
  drops.cursor = (i + 1) % MAX_DROPS
  drops.alive[i] = 1; drops.mode[i] = mode
  drops.px[i] = x; drops.py[i] = y; drops.pz[i] = z
  drops.vx[i] = vx; drops.vy[i] = vy; drops.vz[i] = vz
  drops.size[i] = size; drops.life[i] = mode ? 2.5 : 4
}

/** 定向喷溅：dir 为喷射方向（会被随机扰动） */
export function spray(x: number, y: number, z: number, dx: number, dy: number, dz: number, count: number, speed: number, spread = 0.5, sMin = 0.035, sMax = 0.11) {
  if (!Q.high) count = Math.ceil(count * 0.55)
  for (let k = 0; k < count; k++) {
    const sp = speed * rand(0.35, 1.25)
    const s = rand(sMin, sMax) * (Math.random() < 0.12 ? 1.8 : 1)
    emitDrop(x, y, z,
      (dx + rand(-spread, spread)) * sp,
      (dy + rand(-spread * 0.6, spread)) * sp + rand(0, 2),
      (dz + rand(-spread, spread)) * sp, s)
  }
}

/** 全向爆裂 */
export function burst(x: number, y: number, z: number, count: number, speed: number, sMin = 0.04, sMax = 0.13) {
  if (!Q.high) count = Math.ceil(count * 0.55)
  for (let k = 0; k < count; k++) {
    const a = rand(0, TAU), up = rand(0.15, 1)
    const sp = speed * rand(0.3, 1.1)
    const h = Math.sqrt(1 - up * up)
    emitDrop(x, y, z, Math.cos(a) * h * sp, up * sp * 1.1, Math.sin(a) * h * sp, rand(sMin, sMax))
  }
}

/** 被吸向玩家的血流 */
export function stream(x: number, y: number, z: number, count: number, out = 3) {
  for (let k = 0; k < count; k++) {
    emitDrop(x + rand(-0.3, 0.3), y + rand(0, 0.3), z + rand(-0.3, 0.3), rand(-out, out), rand(1, out * 1.4), rand(-out, out), rand(0.04, 0.09), 1)
  }
}

export function addMist(x: number, y: number, z: number, count: number, speed = 1.5, size = 1.2, life = 1.1, dust = false) {
  if (!Q.high) count = Math.ceil(count * 0.5)
  for (let k = 0; k < count; k++) {
    const i = mist.cursor
    mist.cursor = (i + 1) % MAX_MIST
    mist.px[i] = x + rand(-0.3, 0.3); mist.py[i] = y + rand(-0.2, 0.3); mist.pz[i] = z + rand(-0.3, 0.3)
    mist.vx[i] = rand(-speed, speed); mist.vy[i] = rand(0, speed * 0.6); mist.vz[i] = rand(-speed, speed)
    const l = life * rand(0.7, 1.3)
    mist.life[i] = l; mist.max[i] = l; mist.size[i] = size * rand(0.6, 1.4); mist.dust[i] = dust ? 1 : 0
  }
}

export function addGlow(x: number, y: number, z: number, count: number, speed: number, r: number, g: number, b: number, size = 0.25, life = 0.5, grav = 0) {
  for (let k = 0; k < count; k++) {
    const i = glow.cursor
    glow.cursor = (i + 1) % MAX_GLOW
    const a = rand(0, TAU), up = rand(-0.2, 1), sp = speed * rand(0.3, 1)
    const h = Math.sqrt(Math.max(0, 1 - up * up))
    glow.px[i] = x; glow.py[i] = y; glow.pz[i] = z
    glow.vx[i] = Math.cos(a) * h * sp; glow.vy[i] = up * sp; glow.vz[i] = Math.sin(a) * h * sp
    const l = life * rand(0.6, 1.2)
    glow.life[i] = l; glow.max[i] = l; glow.size[i] = size * rand(0.6, 1.3)
    glow.r[i] = r; glow.g[i] = g; glow.b[i] = b; glow.grav[i] = grav
  }
}

export function addDecal(x: number, z: number, size: number, rot = rand(0, TAU), stretch = 1) {
  let i = decals.cursor
  decals.cursor++
  if (decals.cursor >= MAX_DECALS) decals.cursor = POOL_SLOTS
  decals.x[i] = x; decals.z[i] = z; decals.rot[i] = rot; decals.size[i] = size; decals.stretch[i] = stretch
  decals.birth[i] = fxClock.time; decals.seed[i] = Math.random() * 100; decals.alpha[i] = 1; decals.drained[i] = 0
  markDecal(i)
  return i
}

/** 生成可被吸收的血泊（同时也是一块大血迹） */
export function addPool(x: number, z: number, amount: number, delay = 0.3) {
  // 优先合并到附近的血泊
  for (const p of pools) {
    if (p.active && (p.x - x) ** 2 + (p.z - z) ** 2 < 2.2) {
      p.amount += amount; p.max = Math.max(p.max, p.amount); p.delay = Math.max(p.delay, delay)
      p.size = poolSize(p.max); syncPool(p)
      return p
    }
  }
  const p = pools[poolCursor]
  poolCursor = (poolCursor + 1) % POOL_SLOTS
  p.active = true; p.x = x; p.z = z; p.amount = amount; p.max = amount; p.size = poolSize(amount); p.delay = delay
  const i = p.slot
  decals.x[i] = x; decals.z[i] = z; decals.rot[i] = rand(0, TAU); decals.seed[i] = Math.random() * 100; decals.stretch[i] = rand(1, 1.3)
  decals.birth[i] = fxClock.time
  syncPool(p)
  return p
}
const poolSize = (amount: number) => 1.6 + Math.sqrt(amount) * 0.55
export function syncPool(p: BloodPool) {
  const i = p.slot
  const k = p.active ? Math.max(0, p.amount / p.max) : 0
  decals.size[i] = p.size * (0.35 + 0.65 * Math.sqrt(k))
  decals.alpha[i] = p.active ? 0.25 + 0.75 * k : 0
  markDecal(i)
}

export function addSlash(x: number, y: number, z: number, yaw: number, arc: number, radius: number, dur: number, dir: number, width: number, r = 3, g = 0.05, b = 0.08, tilt = 0) {
  const s = slashes[slashCursor]
  slashCursor = (slashCursor + 1) % slashes.length
  Object.assign(s, { active: true, x, y, z, yaw, arc, radius, t: 0, dur, dir, r, g, b, width, tilt })
}

export function addWave(x: number, z: number, maxR: number, dur: number, r = 2.5, g = 0.1, b = 0.1, thick = 1) {
  const w = waves[waveCursor]
  waveCursor = (waveCursor + 1) % waves.length
  Object.assign(w, { active: true, x, z, r: 0, maxR, t: 0, dur, r0: r, g0: g, b0: b, thick })
}

export function addSpike(x: number, z: number, h: number, delay = 0, dur = 0.7, ult = false) {
  const s = spikes[spikeCursor]
  spikeCursor = (spikeCursor + 1) % spikes.length
  Object.assign(s, { active: true, x, z, t: -delay, dur, h, tx: rand(-0.35, 0.35), tz: rand(-0.35, 0.35), delay, ult })
}

export function resetFx() {
  drops.alive.fill(0)
  decals.drained.fill(1)
  mist.life.fill(0); glow.life.fill(0)
  decals.birth.fill(-999); decals.alpha.fill(0); decals.size.fill(0)
  decals.dirtyMin = 0; decals.dirtyMax = MAX_DECALS - 1
  decals.cursor = POOL_SLOTS
  for (const p of pools) p.active = false
  for (const s of slashes) s.active = false
  for (const w of waves) w.active = false
  for (const s of spikes) s.active = false
  ult.active = false
}

// ═════════════════════ 更新 ═════════════════════
/** tx/ty/tz：吸血目标（玩家胸口），arriveR：到达半径 */
export const DECAL_DRAIN_START = 1.4
export function updateFx(dt: number, tx: number, ty: number, tz: number, arriveR: number) {
  fxClock.time += dt
  // 地面溅射血迹到时被吸走：发射少量回流血滴
  for (let i = POOL_SLOTS; i < MAX_DECALS; i++) {
    if (decals.drained[i] || decals.size[i] <= 0) continue
    if (fxClock.time - decals.birth[i] > DECAL_DRAIN_START) {
      decals.drained[i] = 1
      const n = decals.size[i] > 1 ? 2 : Math.random() < 0.5 ? 1 : 0
      if (n) stream(decals.x[i], 0.05, decals.z[i], n, 1.5)
    }
  }
  const G = 22
  const { px, py, pz, vx, vy, vz, life, alive, mode, size } = drops
  for (let i = 0; i < MAX_DROPS; i++) {
    if (!alive[i]) continue
    life[i] -= dt
    if (life[i] <= 0) { alive[i] = 0; continue }
    if (mode[i] === 1) {
      const dx = tx - px[i], dy = ty - py[i], dz = tz - pz[i]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4
      if (d < arriveR) { alive[i] = 0; continue }
      const sp = 26
      const k = Math.min(1, 7 * dt)
      vx[i] += ((dx / d) * sp - vx[i]) * k
      vy[i] += ((dy / d) * sp - vy[i]) * k
      vz[i] += ((dz / d) * sp - vz[i]) * k
    } else {
      vy[i] -= G * dt
      const drag = 1 - 0.6 * dt
      vx[i] *= drag; vz[i] *= drag
    }
    px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt
    if (mode[i] === 0 && py[i] <= 0.02) {
      alive[i] = 0
      const s = size[i]
      const chance = s > 0.09 ? 0.4 : 0.1
      if (Math.random() < (Q.high ? chance : chance * 0.6)) {
        const v = Math.sqrt(vx[i] * vx[i] + vz[i] * vz[i])
        addDecal(px[i], pz[i], s * (s > 0.09 ? rand(6, 10) : rand(3, 5)) * (1 + Math.min(v, 12) * 0.04), Math.atan2(vx[i], vz[i]), 1 + Math.min(v, 14) * 0.09)
      }
    }
  }
  for (let i = 0; i < MAX_MIST; i++) {
    if (mist.life[i] <= 0) continue
    mist.life[i] -= dt
    const d = 1 - 1.8 * dt
    mist.vx[i] *= d; mist.vy[i] = mist.vy[i] * d - 0.6 * dt; mist.vz[i] *= d
    mist.px[i] += mist.vx[i] * dt; mist.py[i] += mist.vy[i] * dt; mist.pz[i] += mist.vz[i] * dt
  }
  for (let i = 0; i < MAX_GLOW; i++) {
    if (glow.life[i] <= 0) continue
    glow.life[i] -= dt
    const d = 1 - 2.2 * dt
    glow.vx[i] *= d; glow.vz[i] *= d
    glow.vy[i] = glow.vy[i] * d - glow.grav[i] * dt
    glow.px[i] += glow.vx[i] * dt; glow.py[i] += glow.vy[i] * dt; glow.pz[i] += glow.vz[i] * dt
    if (glow.py[i] < 0.05) { glow.py[i] = 0.05; glow.vy[i] *= -0.4 }
  }
  for (const s of slashes) if (s.active && (s.t += dt) >= s.dur) s.active = false
  for (const w of waves) {
    if (!w.active) continue
    w.t += dt
    const k = w.t / w.dur
    w.r = w.maxR * (1 - (1 - k) * (1 - k))
    if (k >= 1) w.active = false
  }
  for (const s of spikes) if (s.active && (s.t += dt) >= s.dur) s.active = false
  if (ult.active && (ult.t += dt) >= ULT_LIFE) ult.active = false
}
