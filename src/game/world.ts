// 核心玩法模拟。所有实体预分配为对象池，每帧原地更新。
import {
  ATTACKS, DASH_CD, DEVOUR_CD, DIFFS, ENEMIES, EVOLVE, FORM_CD, NOVA_CD, SPEAR_CD, type Difficulty, MAX_BLOOD, MAX_MASS, NOVA_COST, PLAZA, AVENUE, SPEAR_COST, UPGRADES, LEVELS, saveUnlocked, type DiffDef,
  clampWalkable, pointInObstacle, pushOutObstacles, type EnemyDef, type EnemyType, type UpgradeDef,
} from './config'
import {
  addDecal, addGlow, addMist, addPool, addSlash, addSpike, addWave, burst, pools, resetFx, spray, stream, syncPool, updateFx,
} from './fx'
import { audio } from './audio'
import { down, hit, input } from './input'
import { angleDiff, clamp, dampAngle, distToSegment, pick, rand, shuffle, TAU } from './math'
import { store, type Phase } from './store'

// ═══════════════════════ 类型 ═══════════════════════
type EState = 'lungeWind' | 'lunge' | 'fuse' | 'chase' | 'windup' | 'strike' | 'recover' | 'charge' | 'chargeWind' | 'stun' | 'stagger' | 'grabbed' | 'drop' | 'shoot' | 'dodge'
export interface Enemy {
  id: number; active: boolean; type: EnemyType; def: EnemyDef
  x: number; z: number; y: number; vx: number; vz: number; yaw: number
  hp: number; maxHp: number; state: EState; t: number; cd: number; cd2: number
  flash: number; walk: number; moveSpd: number; swingHit: number; dashHit: number
  strafe: number; dx: number; dz: number; burstLeft: number; burstT: number; lungeHit: boolean; orbCd: number; wave: boolean; attackAnim: number
}
export interface Corpse { active: boolean; type: EnemyType; x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number; t: number; scale: number; landed: boolean }
export interface Bullet { active: boolean; x: number; y: number; z: number; vx: number; vz: number; life: number; dmg: number; big: boolean }
export interface Hazard { active: boolean; x: number; z: number; r: number; t: number; delay: number; dmg: number; color: 0 | 1 }
export interface TLine { active: boolean; x: number; z: number; yaw: number; len: number; width: number; t: number; dur: number }
export interface Spear { active: boolean; x: number; y: number; z: number; dx: number; dz: number; speed: number; life: number; dmg: number; hits: number[]; bossHit: boolean }
interface Boom { active: boolean; x: number; z: number; r: number; dmg: number; delay: number; fire?: boolean }
interface DangerWave { active: boolean; x: number; z: number; r: number; speed: number; maxR: number; dmg: number; hit: boolean }
export interface DmgNum { x: number; y: number; z: number; v: number; t: number; kind: 0 | 1 | 2 | 3 } // 0 普通 1 暴击 2 玩家受伤 3 治疗

type BState = 'intro' | 'chase' | 'slamWind' | 'slam' | 'beamWind' | 'beam' | 'missiles' | 'chargeWind' | 'charge' | 'stun' | 'summon' | 'recover' | 'execute' | 'devoured' | 'rage'

const MAX_ENEMIES = 64
const MAX_CORPSES = 48

const mkEnemy = (id: number): Enemy => ({
  id, active: false, type: 'thug', def: ENEMIES.thug, x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, hp: 1, maxHp: 1,
  state: 'chase', t: 0, cd: 0, cd2: 0, flash: 0, walk: 0, moveSpd: 0, swingHit: -1, dashHit: -1, strafe: 1, dx: 0, dz: 0,
  burstLeft: 0, burstT: 0, lungeHit: false, orbCd: 0, wave: true, attackAnim: 0,
})

const mkPlayer = () => ({
  x: 0, z: 0, vx: 0, vz: 0, yaw: Math.PI, hp: 120, maxHp: 120, blood: 30, mass: 1, size: 1,
  form: 'claw' as 'claw' | 'blade', moveSpd: 0, walk: 0,
  atkActive: false, atkStep: 0, atkT: 0, atkHit: false, atkQueued: false, nextStep: 0, comboIdle: 0, swingId: 0,
  dashT: 0, dashCd: 0, dashDx: 0, dashDz: 0, dashId: 0, iframe: 0, hurtT: 0,
  devourT: -1, devourDur: 0, devourTarget: -1 as number, devourBoss: false,
  novaT: -1, spearCd: 0, formT: 0, evolve: 0, dead: false, absorbing: 0, atkYaw: 0, inputLock: 0, novaCd: 0, devourCd: 0, stunT: 0, cdMul: 1,
  // 升级属性
  dmgMul: 1, atkSpeed: 1, lifesteal: 0, absorbMul: 1, spearCount: 1, spearMul: 1, spearBoom: false,
  dashCdMul: 1, dashDmg: false, orbs: 0, corpse: false, thorns: 0, devourMul: 1, massMul: 1,
})
export type Player = ReturnType<typeof mkPlayer>

const mkBoss = () => ({
  active: false, x: 0, z: 0, y: 0, yaw: 0, hp: 5600, maxHp: 5600, state: 'intro' as BState, t: 0, cd: 2, phase: 1,
  poise: 0, poiseMax: 1100, flash: 0, walk: 0, moveSpd: 0, scale: 3.4, radius: 1.9,
  beamYaw: 0, beamFrom: 0, beamTo: 0, beamTick: 0, dx: 0, dz: 0, summon70: false, summon40: false,
  missileLeft: 0, missileT: 0, swingHit: -1, dashHit: -1, devourT: 0, attackAnim: 0, lastAtk: '',
})
export type Boss = ReturnType<typeof mkBoss>

// ═══════════════════════ 世界 ═══════════════════════
export const world = {
  phase: 'title' as Phase,
  diff: 'normal' as Difficulty,
  level: 0,
  time: 0, realTime: 0,
  hitstop: 0, slowT: 0, slowF: 1,
  shake: 0, zoomPunch: 0, kickX: 0, kickZ: 0,
  devourHint: -1, // -1 无，-2 Boss，其余为敌人 id
  aimX: 0, aimZ: -5,
  player: mkPlayer(),
  enemies: Array.from({ length: MAX_ENEMIES }, (_, i) => mkEnemy(i)),
  corpses: Array.from({ length: MAX_CORPSES }, (): Corpse => ({ active: false, type: 'thug', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, t: 0, scale: 1, landed: false })),
  bullets: Array.from({ length: 160 }, (): Bullet => ({ active: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, life: 0, dmg: 0, big: false })),
  hazards: Array.from({ length: 40 }, (): Hazard => ({ active: false, x: 0, z: 0, r: 1, t: 0, delay: 1, dmg: 0, color: 0 })),
  lines: Array.from({ length: 16 }, (): TLine => ({ active: false, x: 0, z: 0, yaw: 0, len: 1, width: 1, t: 0, dur: 1 })),
  spears: Array.from({ length: 30 }, (): Spear => ({ active: false, x: 0, y: 0, z: 0, dx: 0, dz: 0, speed: 0, life: 0, dmg: 0, hits: [], bossHit: false })),
  booms: Array.from({ length: 40 }, (): Boom => ({ active: false, x: 0, z: 0, r: 1, dmg: 0, delay: 0 })),
  dwaves: Array.from({ length: 12 }, (): DangerWave => ({ active: false, x: 0, z: 0, r: 0, speed: 1, maxR: 1, dmg: 0, hit: false })),
  dmgNums: Array.from({ length: 56 }, (): DmgNum => ({ x: 0, y: 0, z: 0, v: 0, t: 99, kind: 0 })),
  dmgCursor: 0,
  boss: mkBoss(),
  waveIdx: -1,
  queue: [] as EnemyType[],
  spawnT: 0,
  killsLeft: 0,
  betweenT: -1,
  bossWave: false,
  victoryT: -1,
  deadT: -1,
  combo: 0, comboT: 0,
  stats: { time: 0, kills: 0, devours: 0, maxCombo: 0, maxMass: 1, damage: 0 },
  owned: {} as Record<string, number>,
  bannerId: 0,
  uiT: 0,
  heartT: 0,
  prompt: null as string | null,
  promptT: 0,
}
export type World = typeof world
let WAVE_TOTAL = 0
const P = () => world.player
// 难度 × 关卡 的合成倍率：开局时算一次，避免热循环里分配对象
let DD: DiffDef = DIFFS.normal
const D = () => DD
const L = () => LEVELS[world.level]
const WAVES_ = () => L().waves

// ═══════════════════════ 工具 ═══════════════════════
const massDmg = () => 1 + (P().size - 1) * 0.55
const pRadius = () => 0.55 * P().size
const rangeMul = () => 0.55 + 0.45 * P().size

function slow(dur: number, f: number) {
  if (f <= world.slowF || world.slowT <= 0) { world.slowT = Math.max(world.slowT, dur); world.slowF = f }
}
function stop(dur: number) { world.hitstop = Math.max(world.hitstop, dur) }
function shake(v: number) { world.shake = Math.min(1.2, world.shake + v) }
/** 方向性镜头冲击：沿打击方向推一下镜头，比随机震动更有“打实了”的感觉 */
function kick(dx: number, dz: number, v: number) { world.kickX += dx * v; world.kickZ += dz * v }

/** 辅助瞄准：在 aimYaw 附近 cone 弧度内找最近的目标 */
function assistTarget(aimYaw: number, maxD: number, cone: number) {
  const p = P()
  let best = -1, bx = 0, bz = 0, bd = Infinity, bestScore = Infinity
  for (const e of world.enemies) {
    if (!e.active || e.state === 'drop' || e.state === 'grabbed') continue
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz)
    if (d > maxD + e.def.radius) continue
    const da = Math.abs(angleDiff(aimYaw, Math.atan2(dx, dz)))
    if (da > cone && d > pRadius() + e.def.radius + 0.3) continue
    const score = d * (1 + da * 1.5)
    if (score < bestScore) { bestScore = score; best = e.id; bx = e.x; bz = e.z; bd = d - e.def.radius }
  }
  const b = world.boss
  if (b.active && b.state !== 'intro' && b.state !== 'devoured') {
    const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz)
    const da = Math.abs(angleDiff(aimYaw, Math.atan2(dx, dz)))
    if (d < maxD + b.radius && da < cone && d * (1 + da * 1.5) < bestScore) { best = -2; bx = b.x; bz = b.z; bd = d - b.radius }
  }
  return best === -1 ? null : { x: bx, z: bz, d: bd }
}

function dmgNum(x: number, y: number, z: number, v: number, kind: DmgNum['kind']) {
  const d = world.dmgNums[world.dmgCursor]
  world.dmgCursor = (world.dmgCursor + 1) % world.dmgNums.length
  d.x = x + rand(-0.4, 0.4); d.y = y; d.z = z + rand(-0.4, 0.4); d.v = Math.round(v); d.t = 0; d.kind = kind
}

function banner(title: string, sub: string, kind: 'wave' | 'evolve' | 'boss' | 'clear') {
  world.bannerId++
  store.set({ banner: { id: world.bannerId, title, sub, kind } })
}

function flashPrompt(text: string, t = 1.2) { world.prompt = text; world.promptT = t }

// ═══════════════════════ 流程 ═══════════════════════
export function setPhase(phase: Phase) {
  if (phase === 'playing') { P().inputLock = 0.25; input.lmb = false; input.rmb = false }
  world.phase = phase
  store.set({ phase })
}

export function newGame(level = store.get().level) {
  world.diff = store.get().difficulty
  world.level = Math.max(0, Math.min(LEVELS.length - 1, level))
  const base = DIFFS[world.diff], lv = L()
  DD = { ...base, hp: base.hp * lv.hp, dmg: base.dmg * lv.dmg, bullet: base.bullet * lv.bullet }
  store.set({ level: world.level, justUnlocked: -1 })
  resetFx()
  world.player = mkPlayer()
  for (const e of world.enemies) e.active = false
  for (const c of world.corpses) c.active = false
  for (const b of world.bullets) b.active = false
  for (const h of world.hazards) h.active = false
  for (const l of world.lines) l.active = false
  for (const s of world.spears) s.active = false
  for (const b of world.booms) b.active = false
  for (const w of world.dwaves) w.active = false
  for (const d of world.dmgNums) d.t = 99
  world.boss = mkBoss()
  world.time = 0; world.hitstop = 0; world.slowT = 0; world.shake = 0
  world.waveIdx = -1; world.queue = []; world.killsLeft = 0; world.betweenT = -1; world.bossWave = false
  world.victoryT = -1; world.deadT = -1; world.combo = 0; world.comboT = 0
  world.stats = { time: 0, kills: 0, devours: 0, maxCombo: 0, maxMass: 1, damage: 0 }
  world.owned = {}
  world.prompt = null
  // 开场：脚下一大滩血
  addPool(0, 3, 30)
  audio.init()
  audio.intensity = 0
  audio.startMusic()
  setPhase('playing')
  store.set({ boss: null, owned: {}, choices: [], showHelp: true })
  startWave(0)
}

function startWave(i: number) {
  world.waveIdx = i
  const w = WAVES_()[i]
  const grunts: EnemyType[] = []
  const elites: EnemyType[] = []
  for (const [t, n] of Object.entries(w.spawns) as [EnemyType, number][]) {
    for (let k = 0; k < n; k++) (ENEMIES[t].elite ? elites : grunts).push(t)
  }
  if (i >= 2) for (let k = 0; k < D().extraElite; k++) elites.push(k % 2 === 0 ? 'hunter' : 'brute')
  else if (i === 1 && D().extraElite >= 2) elites.push('brute')
  shuffle(grunts)
  // 精英怪插在队列 35%~80% 处
  elites.forEach((e, k) => {
    const pos = Math.floor(grunts.length * (0.3 + (0.5 * (k + 1)) / (elites.length + 1)))
    grunts.splice(pos, 0, e)
  })
  world.queue = grunts
  world.killsLeft = grunts.length
  WAVE_TOTAL = grunts.length
  world.spawnT = 1.2
  world.betweenT = -1
  audio.intensity = i >= 2 ? 1 : i >= 1 ? 1 : 0
  banner(w.title, w.sub, 'wave')
}

function startBoss() {
  world.waveIdx = WAVES_().length
  world.bossWave = true
  const b = world.boss
  Object.assign(b, mkBoss())
  b.active = true
  b.hp = b.maxHp = Math.round(b.maxHp * D().hp * L().bossHp)
  b.x = 0; b.z = -18; b.y = 40; b.state = 'intro'; b.t = 0
  const p = P()
  if (Math.hypot(p.x - b.x, p.z - b.z) < 10) b.z = p.z > 0 ? -18 : 18
  audio.intensity = 2
  banner('净化者 · 零号', 'PURIFIER-0 · 城市防卫最终兵器', 'boss')
}

export function chooseUpgrade(id: string) {
  const p = P()
  world.owned[id] = (world.owned[id] ?? 0) + 1
  switch (id) {
    case 'claw': p.dmgMul += 0.25; break
    case 'frenzy': p.atkSpeed += 0.18; break
    case 'heart': p.maxHp += 40; p.hp = p.maxHp; break
    case 'siphon': p.absorbMul += 0.6; break
    case 'lifesteal': p.lifesteal += 0.05; break
    case 'split': p.spearCount += 2; break
    case 'spearboom': p.spearBoom = true; p.spearMul += 0.4; break
    case 'dash': p.dashCdMul *= 0.65; p.dashDmg = true; break
    case 'haste': p.cdMul *= 0.75; break
    case 'orbs': p.orbs += p.orbs === 0 ? 3 : 2; break
    case 'corpse': p.corpse = true; break
    case 'thorns': p.thorns += 1; break
    case 'glutton': p.devourMul += 0.6; p.massMul += 0.5; break
    case 'giant': p.mass = Math.min(MAX_MASS, p.mass + 0.35); p.maxHp += 25; p.hp += 25; break
  }
  audio.pick()
  setPhase('playing')
  store.set({ owned: { ...world.owned }, choices: [] })
  if (world.waveIdx + 1 < WAVES_().length) startWave(world.waveIdx + 1)
  else startBoss()
}

function rollChoices(): UpgradeDef[] {
  const avail = UPGRADES.filter((u) => (world.owned[u.id] ?? 0) < u.max)
  const weighted: UpgradeDef[] = []
  for (const u of avail) {
    const w = u.rarity === 'common' ? 5 : u.rarity === 'rare' ? 3 : 2
    for (let k = 0; k < w; k++) weighted.push(u)
  }
  const out: UpgradeDef[] = []
  let guard = 0
  while (out.length < 3 && guard++ < 200 && weighted.length) {
    const u = pick(weighted)
    if (!out.includes(u)) out.push(u)
  }
  return out
}

// ═══════════════════════ 生成敌人 ═══════════════════════
function spawnEnemy(type: EnemyType, wave = true, at?: { x: number; z: number }) {
  const e = world.enemies.find((x) => !x.active)
  if (!e) return null
  const def = ENEMIES[type]
  const p = P()
  Object.assign(e, mkEnemy(e.id))
  e.active = true; e.type = type; e.def = def; e.hp = e.maxHp = Math.round(def.hp * D().hp); e.wave = wave
  e.strafe = Math.random() < 0.5 ? -1 : 1
  e.cd = rand(0.8, 2)
  e.cd2 = rand(3, 5)
  if (at) {
    e.x = at.x; e.z = at.z
  } else if (def.elite) {
    // 精英：从天而降
    for (let k = 0; k < 20; k++) {
      e.x = rand(-PLAZA + 6, PLAZA - 6); e.z = rand(-PLAZA + 6, PLAZA - 6)
      if (Math.hypot(e.x - p.x, e.z - p.z) > 12 && !pointInObstacle(e.x, e.z)) break
    }
    e.y = 28; e.state = 'drop'
  } else {
    // 从四条大道口跑进来，选离玩家较远的路口
    const mouths: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]]
    let best = mouths[0], bestD = -1
    for (let k = 0; k < 3; k++) {
      const m = pick(mouths)
      const d = Math.hypot(m[0] * PLAZA - p.x, m[1] * PLAZA - p.z) + rand(0, 25)
      if (d > bestD) { bestD = d; best = m }
    }
    const depth = PLAZA + rand(2, 12)
    const lat = rand(-AVENUE + 1, AVENUE - 1)
    e.x = best[0] !== 0 ? best[0] * depth : lat
    e.z = best[1] !== 0 ? best[1] * depth : lat
  }
  e.yaw = Math.atan2(p.x - e.x, p.z - e.z)
  return e
}

function aliveWaveEnemies() {
  let n = 0
  for (const e of world.enemies) if (e.active) n++
  return n
}

// ═══════════════════════ 伤害 ═══════════════════════
interface HitOpts { knock: number; kx: number; kz: number; crit?: boolean; heavy?: boolean; noNum?: boolean; source?: 'melee' | 'spear' | 'nova' | 'orb' | 'boom' | 'dash' | 'thorn' }

export function damageEnemy(e: Enemy, dmg: number, o: HitOpts) {
  if (!e.active || e.state === 'grabbed' || e.state === 'drop') return false
  const p = P()
  let d = dmg * e.def.armor
  if (e.state === 'stun') d *= 1.5
  e.hp -= d
  e.flash = 0.12
  world.stats.damage += d
  if (p.lifesteal > 0) p.hp = Math.min(p.maxHp, p.hp + d * p.lifesteal * D().heal)
  const s = e.def.scale
  const hy = 1.15 * s
  // 血液喷溅：沿击退方向
  const n = Math.min(26, 6 + Math.floor(d * 0.35))
  spray(e.x, hy, e.z, o.kx, 0.35, o.kz, n, 6 + o.knock * 0.35, 0.55)
  if (o.heavy || d > 40) addMist(e.x, hy, e.z, 3, 2.2, 1.1)
  if (!o.noNum) dmgNum(e.x, hy + 1 * s, e.z, d, o.crit ? 1 : 0)
  // 击退与硬直
  const kr = 1 - e.def.knockRes
  e.vx += o.kx * o.knock * kr
  e.vz += o.kz * o.knock * kr
  if (!e.def.elite && e.state !== 'stun') { e.state = 'stagger'; e.t = o.heavy ? 0.45 : 0.25 }
  else if (e.def.elite && o.heavy && e.state === 'windup' && Math.random() < 0.4) { e.state = 'stagger'; e.t = 0.3 }
  if (e.hp <= 0) killEnemy(e, o.kx, o.kz, o.knock, false)
  return true
}

function killEnemy(e: Enemy, kx: number, kz: number, force: number, devoured: boolean) {
  e.active = false
  const p = P()
  const s = e.def.scale
  if (e.wave) world.killsLeft--
  world.stats.kills++
  world.combo++; world.comboT = 3.2
  world.stats.maxCombo = Math.max(world.stats.maxCombo, world.combo)
  if (!devoured) {
    // 尸体
    const c = world.corpses.find((x) => !x.active) ?? world.corpses.reduce((a, b) => (a.t > b.t ? a : b))
    const f = Math.min(force, 22)
    Object.assign(c, {
      active: true, type: e.type, x: e.x, y: 0, z: e.z, vx: kx * f * 0.85 + e.vx * 0.3, vy: 4 + f * 0.45, vz: kz * f * 0.85 + e.vz * 0.3,
      yaw: Math.atan2(-kx, -kz), pitch: 0, t: 0, scale: s, landed: false,
    })
    spray(e.x, 1.1 * s, e.z, kx, 0.5, kz, e.def.elite ? 50 : 26, 9 + f * 0.3, 0.7, 0.04, 0.14)
    burst(e.x, 1.2 * s, e.z, e.def.elite ? 40 : 14, 7)
    addMist(e.x, 1.1 * s, e.z, e.def.elite ? 10 : 4, 2.5, 1.3 * s)
    addPool(e.x + kx * 1.2, e.z + kz * 1.2, e.def.blood, e.def.elite ? 0.45 : 0.3)
    audio.squelch(e.def.elite)
    if (p.corpse) {
      const b = world.booms.find((x) => !x.active)
      if (b) Object.assign(b, { active: true, x: e.x, z: e.z, r: 3 + s, dmg: 20 * p.dmgMul, delay: 0.18, fire: false })
    }
  }
  if (e.type === 'bomber' && !devoured) {
    const b = world.booms.find((x) => !x.active)
    if (b) Object.assign(b, { active: true, x: e.x, z: e.z, r: 3.8, dmg: 45, delay: 0.12, fire: true })
  }
  if (e.def.elite) { slow(0.35, 0.25); shake(0.5) }
  // 波次最后一个敌人：慢动作
  if (!world.bossWave && world.killsLeft <= 0 && world.queue.length === 0) { slow(1.0, 0.2); shake(0.4) }
}

function hurtPlayer(dmg: number, sx: number, sz: number, knock = 6) {
  const p = P()
  if (p.iframe > 0 || p.devourT >= 0 || p.dead || world.phase !== 'playing') return false
  dmg = Math.round(dmg * D().dmg)
  p.hp -= dmg
  // 惩罚：失去血量，较重的攻击会打断出招并短暂硬直
  p.blood = Math.max(0, p.blood - dmg * 0.6)
  if (dmg >= 10) { p.atkActive = false; p.atkQueued = false; p.stunT = Math.min(0.4, 0.14 + dmg * 0.006); p.novaT = -1 }
  p.iframe = 0.45; p.hurtT = 0.25
  const dx = p.x - sx, dz = p.z - sz
  const d = Math.hypot(dx, dz) || 1
  p.vx += (dx / d) * knock; p.vz += (dz / d) * knock
  spray(p.x, 1.2 * p.size, p.z, dx / d, 0.4, dz / d, 14, 7, 0.6)
  shake(0.35 + dmg * 0.01)
  audio.hurt()
  dmgNum(p.x, 2.4 * p.size, p.z, dmg, 2)
  store.set({ hurtPulse: store.get().hurtPulse + 1 })
  if (p.thorns > 0) {
    const R = 3.5 * rangeMul()
    for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; addSpike(p.x + Math.cos(a) * R * 0.7, p.z + Math.sin(a) * R * 0.7, 1.6 * p.size, k * 0.01, 0.5) }
    for (const e of world.enemies) {
      if (!e.active) continue
      const ex = e.x - p.x, ez = e.z - p.z, ed = Math.hypot(ex, ez)
      if (ed < R + e.def.radius) damageEnemy(e, 28 * p.thorns * p.dmgMul, { knock: 8, kx: ex / (ed || 1), kz: ez / (ed || 1), source: 'thorn' })
    }
  }
  if (p.hp <= 0) {
    p.hp = 0; p.dead = true
    burst(p.x, 1.2 * p.size, p.z, 120, 12); addMist(p.x, 1.2, p.z, 20, 3, 2)
    addPool(p.x, p.z, 60)
    slow(2.5, 0.25); shake(1)
    audio.roar(0.6)
    world.deadT = 0
  }
  return true
}

function damageBoss(dmg: number, crit = false, heavy = false) {
  const b = world.boss
  if (!b.active || b.state === 'intro' || b.state === 'execute' || b.state === 'devoured') return false
  let d = dmg
  if (b.state === 'stun') d *= 1.5
  b.hp -= d; b.flash = 0.1
  world.stats.damage += d
  const p = P()
  if (p.lifesteal > 0) p.hp = Math.min(p.maxHp, p.hp + d * p.lifesteal)
  dmgNum(b.x, 2.6 * b.scale * 0.6, b.z, d, crit ? 1 : 0)
  const dx = b.x - p.x, dz = b.z - p.z, dd = Math.hypot(dx, dz) || 1
  spray(b.x - (dx / dd) * b.radius, 1.6 * b.scale * 0.55, b.z - (dz / dd) * b.radius, dx / dd, 0.4, dz / dd, Math.min(22, 6 + Math.floor(d * 0.25)), 7, 0.6)
  if (b.state !== 'stun') {
    b.poise += d * (heavy ? 1.4 : 1)
    if (b.poise >= b.poiseMax) {
      b.poise = 0; b.state = 'stun'; b.t = 0
      clearBossAttacks()
      banner('破防！', '净化者失衡——全力输出', 'clear')
      slow(0.5, 0.25); shake(0.7); audio.explosion(true)
      addGlow(b.x, 3, b.z, 40, 12, 3, 2, 0.6, 0.35, 0.8, 10)
    }
  }
  if (b.phase === 1 && b.hp < b.maxHp * 0.5) {
    b.phase = 2; b.state = 'rage'; b.t = 0
    clearBossAttacks()
    banner('净化者 · 狂暴', '它开始不惜一切代价', 'boss')
    audio.roar(0.8)
  }
  if (b.hp <= 1) {
    b.hp = 1; b.state = 'execute'; b.t = 0
    clearBossAttacks()
    for (const e of world.enemies) if (e.active && !e.def.elite) killEnemy(e, rand(-1, 1), rand(-1, 1), 10, false)
    slow(1.2, 0.2); shake(0.9)
    banner('处决', '靠近并按 F 吞噬净化者', 'boss')
  }
  return true
}

function clearBossAttacks() {
  for (const h of world.hazards) h.active = false
  for (const l of world.lines) l.active = false
  world.boss.missileLeft = 0
}

function crit() { return Math.random() < 0.12 }

// ═══════════════════════ 玩家 ═══════════════════════
function startAttack(step: number) {
  const p = P()
  p.atkActive = true; p.atkStep = step; p.atkT = 0; p.atkHit = false; p.atkQueued = false
  p.swingId++
  const def = ATTACKS[p.form][step]
  const R = def.range * rangeMul()
  const aimYaw = Math.atan2(world.aimX - p.x, world.aimZ - p.z)
  p.atkYaw = aimYaw
  // 吸附：鼠标方向 ±55° 内、1.9 倍攻击距离内的目标 → 转向并突进到贴脸
  const t = assistTarget(aimYaw, R * 1.9 + 1.5, 0.95)
  if (t) {
    const ty = Math.atan2(t.x - p.x, t.z - p.z)
    p.atkYaw = ty; p.yaw = ty
    const gap = t.d - R * 0.55
    if (gap > 0) {
      const v = Math.min(gap * 9.5, 46)
      p.vx += Math.sin(ty) * v; p.vz += Math.cos(ty) * v
    }
  }
}

function meleeHit() {
  const p = P()
  const def = ATTACKS[p.form][p.atkStep]
  const R = def.range * rangeMul()
  const full = def.arc >= TAU - 0.01
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw)
  let hits = 0, kills = 0
  const base = def.dmg * p.dmgMul * massDmg()
  for (const e of world.enemies) {
    if (!e.active || e.swingHit === p.swingId) continue
    const dx = e.x - p.x, dz = e.z - p.z
    const d = Math.hypot(dx, dz)
    if (d > R + e.def.radius * e.def.scale * 0.8) continue
    if (!full && Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) > def.arc / 2 && d > e.def.radius + pRadius()) continue
    e.swingHit = p.swingId
    const c = crit()
    const kx = d > 0.01 ? dx / d : fx, kz = d > 0.01 ? dz / d : fz
    if (damageEnemy(e, base * rand(0.9, 1.1) * (c ? 1.8 : 1), { knock: def.knock, kx, kz, crit: c, heavy: def.heavy, source: 'melee' })) { hits++; if (!e.active) kills++ }
  }
  const b = world.boss
  if (b.active && b.swingHit !== p.swingId) {
    const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz)
    if (d < R + b.radius && (full || Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) < def.arc / 2 + 0.4)) {
      b.swingHit = p.swingId
      const c = crit()
      if (damageBoss(base * rand(0.9, 1.1) * (c ? 1.8 : 1), c, def.heavy)) hits++
    }
  }
  // 挥砍可以斩断子弹
  for (const bl of world.bullets) {
    if (!bl.active) continue
    const dx = bl.x - p.x, dz = bl.z - p.z, d = Math.hypot(dx, dz)
    if (d < R + 0.5 && (full || Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) < def.arc / 2)) {
      bl.active = false
      addGlow(bl.x, bl.y, bl.z, 6, 6, 3, 2, 0.5, 0.15, 0.3, 8)
    }
  }
  // 视觉
  const sy = 1.05 * p.size
  if (full) {
    addSlash(p.x, sy * 0.6, p.z, p.yaw, TAU, R, 0.28, def.swing >= 0 ? 1 : -1, p.form === 'blade' ? 0.55 : 0.4)
    if (p.form === 'claw') {
      addWave(p.x, p.z, R * 1.1, 0.35, 2.5, 0.12, 0.1, 1)
      for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + rand(-0.2, 0.2); addSpike(p.x + Math.cos(a) * R * 0.55, p.z + Math.sin(a) * R * 0.55, 1.2 * p.size, 0.02, 0.45) }
      burst(p.x, 0.2, p.z, 10, 6)
    }
  } else {
    addSlash(p.x, sy, p.z, p.yaw, def.arc, R, p.form === 'blade' ? 0.22 : 0.16, def.swing, p.form === 'blade' ? 0.5 : 0.35, 3.2, 0.06, 0.08, def.swing * 0.25)
  }
  audio.slash(!!def.heavy, p.form === 'blade')
  if (hits > 0) {
    audio.hit(!!def.heavy)
    stop((def.heavy ? 0.085 : 0.05) + Math.min(kills, 4) * 0.018)
    shake(def.heavy ? 0.32 : 0.1 + Math.min(hits, 5) * 0.025)
    kick(fx, fz, def.heavy ? 0.9 : 0.45 + Math.min(hits, 4) * 0.08)
    if (kills > 0) world.zoomPunch = Math.min(0.5, world.zoomPunch + 0.08 * kills)
  }
  // 小幅前冲（打空时也有前压感）
  p.vx += fx * def.lunge * 0.6; p.vz += fz * def.lunge * 0.6
}

function throwSpear() {
  const p = P()
  if (p.spearCd > 0) return
  if (p.blood < SPEAR_COST) { flashPrompt('血量不足——击杀敌人吸干血液'); audio.ui(); p.spearCd = 0.25; return }
  p.blood -= SPEAR_COST
  p.spearCd = SPEAR_CD * p.cdMul
  const n = p.spearCount
  const aimYaw = Math.atan2(world.aimX - p.x, world.aimZ - p.z)
  const t = assistTarget(aimYaw, 24, 0.2)
  const baseYaw = t ? Math.atan2(t.x - p.x, t.z - p.z) : aimYaw
  p.yaw = baseYaw
  for (let k = 0; k < n; k++) {
    const off = n === 1 ? 0 : (k - (n - 1) / 2) * 0.2
    const a = baseYaw + off
    const s = world.spears.find((x) => !x.active)
    if (!s) break
    Object.assign(s, {
      active: true, x: p.x + Math.sin(a) * 0.8, y: 1.25 * p.size, z: p.z + Math.cos(a) * 0.8, dx: Math.sin(a), dz: Math.cos(a),
      speed: 42, life: 0.55 + 0.12 * p.size, dmg: 26 * p.dmgMul * p.spearMul * massDmg(), bossHit: false,
    })
    s.hits.length = 0
  }
  spray(p.x, 1.2 * p.size, p.z, Math.sin(p.yaw), 0.2, Math.cos(p.yaw), 10, 8, 0.3)
  audio.spear()
  shake(0.08)
}

function doNova() {
  const p = P()
  const R = 8 + 2.2 * p.size
  const base = 80 * p.dmgMul * massDmg()
  for (const e of world.enemies) {
    if (!e.active) continue
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz)
    if (d > R + e.def.radius) continue
    const k = 1 - (d / R) * 0.4
    damageEnemy(e, base * k, { knock: 22, kx: dx / (d || 1), kz: dz / (d || 1), heavy: true, source: 'nova' })
  }
  const b = world.boss
  if (b.active && Math.hypot(b.x - p.x, b.z - p.z) < R + b.radius) damageBoss(base * 1.3, false, true)
  for (const bl of world.bullets) if (bl.active && Math.hypot(bl.x - p.x, bl.z - p.z) < R) bl.active = false
  // 血棘环
  for (let r = 2; r < R; r += 1.5) {
    const n = Math.floor((r * TAU) / 1.7)
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + rand(-0.1, 0.1)
      addSpike(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, rand(1.6, 3.2) * (1 - r / R * 0.4) * Math.sqrt(p.size), r / 28, 0.75)
    }
  }
  addWave(p.x, p.z, R * 1.15, 0.5, 3, 0.15, 0.12, 1.4)
  addWave(p.x, p.z, R * 0.7, 0.35, 4, 0.4, 0.3, 0.8)
  burst(p.x, 0.5, p.z, 120, 14, 0.05, 0.16)
  addMist(p.x, 0.6, p.z, 20, 6, 2)
  for (let k = 0; k < 14; k++) { const a = rand(0, TAU), r = rand(1, R); addDecal(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, rand(0.8, 2.2)) }
  stop(0.12); shake(1); slow(0.35, 0.35)
  world.zoomPunch = 0.6
  audio.nova()
}

function gainBlood(units: number) {
  const p = P()
  p.hp = Math.min(p.maxHp, p.hp + units * 0.28 * D().heal * (1 + (p.absorbMul - 1) * 0.65))
  units *= 1 + (p.absorbMul - 1) * 0.65
  p.blood = Math.min(MAX_BLOOD, p.blood + units)
  p.mass = Math.min(MAX_MASS, p.mass + (units * 0.00072 * p.massMul) / p.mass)
}

function updatePlayer(dt: number) {
  const p = P()
  if (p.dead) return
  p.iframe -= dt; p.hurtT -= dt; p.dashCd -= dt; p.spearCd -= dt; p.formT -= dt
  p.novaCd -= dt; p.devourCd -= dt; p.stunT -= dt
  // 尺寸平滑
  p.size += (p.mass - p.size) * Math.min(1, dt * 2.5)
  p.maxHp = Math.max(p.maxHp, 0)
  const hpBonus = Math.floor((p.mass - 1) * 60)
  const effMax = baseMaxHp() + hpBonus
  if (effMax !== p.maxHp) { p.hp += Math.max(0, effMax - p.maxHp); p.maxHp = effMax }

  // 进化
  const next = EVOLVE[p.evolve]
  if (next && p.mass >= next.mass) {
    p.evolve++
    banner(`进化 · ${next.name}`, next.sub, 'evolve')
    audio.evolve()
    addWave(p.x, p.z, 10, 0.6, 3, 0.1, 0.1, 1.2)
    burst(p.x, 1.5 * p.size, p.z, 50, 9)
    slow(0.6, 0.3); shake(0.6)
    world.zoomPunch = 0.5
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3)
  }

  // ── 吞噬中 ──
  if (p.devourT >= 0) {
    updateDevour(dt)
    return
  }

  // ── 输入 ──
  let mx = 0, mz = 0
  if (down('KeyW', 'ArrowUp')) mz -= 1
  if (down('KeyS', 'ArrowDown')) mz += 1
  if (down('KeyA', 'ArrowLeft')) mx -= 1
  if (down('KeyD', 'ArrowRight')) mx += 1
  const ml = Math.hypot(mx, mz)
  if (ml > 0) { mx /= ml; mz /= ml }

  // 朝向鼠标
  const ax = world.aimX - p.x, az = world.aimZ - p.z
  const aimYaw = Math.atan2(ax, az)
  p.yaw = dampAngle(p.yaw, p.atkActive ? p.atkYaw : aimYaw, p.atkActive ? 40 : 20, dt)
  p.inputLock -= dt

  // 形态切换
  if (hit('Tab', 'Digit1', 'Digit2', 'Wheel') && p.formT <= -FORM_CD + 0.25) {
    const want = hit('Digit1') ? 'claw' : hit('Digit2') ? 'blade' : p.form === 'claw' ? 'blade' : 'claw'
    if (want !== p.form) {
      p.form = want; p.formT = 0.25; p.atkActive = false; p.nextStep = 0
      burst(p.x + Math.sin(p.yaw) * 0.6, 1.2 * p.size, p.z + Math.cos(p.yaw) * 0.6, 24, 5)
      audio.squelch(false)
    }
  }

  // 冲刺
  if (hit('Space', 'ShiftLeft', 'ShiftRight') && p.dashCd <= 0 && p.stunT <= 0) {
    const dx = ml > 0 ? mx : Math.sin(p.yaw), dz = ml > 0 ? mz : Math.cos(p.yaw)
    p.dashT = 0.17; p.dashDx = dx; p.dashDz = dz; p.iframe = Math.max(p.iframe, 0.3)
    p.dashCd = DASH_CD * p.dashCdMul; p.dashId++
    p.atkActive = false
    audio.dash()
    addMist(p.x, 1, p.z, 5, 1, 1.3)
  }

  // 吞噬（并更新地面提示圈）
  {
    const b = world.boss
    const bossOk = b.active && b.state === 'execute' && Math.hypot(b.x - p.x, b.z - p.z) < 2.4 + 1.1 * p.size + b.radius + 1.5
    const de = bossOk || p.devourCd > 0 ? null : findDevour()
    world.devourHint = bossOk ? -2 : de ? de.id : -1
  }
  if (hit('KeyF', 'KeyE')) tryDevour()
  if (p.devourT >= 0) return

  // 血爆
  if (hit('KeyQ') && p.novaT < 0) {
    if (p.novaCd > 0) { flashPrompt(`血爆冷却中 ${p.novaCd.toFixed(1)}s`, 0.8); audio.ui() }
    else if (p.blood >= NOVA_COST) { p.blood -= NOVA_COST; p.novaT = 0; p.novaCd = NOVA_CD * p.cdMul; p.atkActive = false; audio.squelch(true) }
    else { flashPrompt(`血爆需要 ${NOVA_COST} 血量`); audio.ui() }
  }
  if (p.novaT >= 0) {
    p.novaT += dt
    p.vx *= 0.8; p.vz *= 0.8
    if (Math.random() < 0.6) stream(p.x + rand(-3, 3), 0.1, p.z + rand(-3, 3), 1, 2)
    if (p.novaT >= 0.24) { doNova(); p.novaT = -1 }
  }

  // 血矛
  if ((input.rmbPressed || input.rmb) && p.novaT < 0 && p.stunT <= 0) throwSpear()

  // 近战
  const atkDefs = ATTACKS[p.form]
  if (p.atkActive) {
    const def = atkDefs[p.atkStep]
    p.atkT += dt * p.atkSpeed
    if (!p.atkHit && p.atkT >= def.hitAt) { p.atkHit = true; meleeHit() }
    if (input.lmbPressed && p.atkT > def.dur * 0.1) p.atkQueued = true
    if (p.atkT >= def.dur) {
      p.atkActive = false
      p.nextStep = (p.atkStep + 1) % 3
      p.comboIdle = 0
      if (p.atkQueued || input.lmb) startAttack(p.nextStep)
    }
  } else {
    p.comboIdle += dt
    if (p.comboIdle > 0.55) p.nextStep = 0
    if ((input.lmbPressed || input.lmb) && p.novaT < 0 && p.dashT <= 0 && p.inputLock <= 0 && p.stunT <= 0) startAttack(p.nextStep)
  }

  // 移动
  const baseSpd = clamp(9.2 * (1 - (p.size - 1) * 0.1), 7, 10)
  let spd = baseSpd * (p.atkActive ? 0.5 : 1) * (p.stunT > 0 ? 0.3 : 1) * (p.novaT >= 0 ? 0 : 1)
  let vx = mx * spd, vz = mz * spd
  if (p.dashT > 0) {
    p.dashT -= dt
    vx = p.dashDx * 34; vz = p.dashDz * 34
    if (Math.random() < 0.8) addMist(p.x, 0.8 * p.size, p.z, 1, 0.5, 1.1 * p.size, 0.6)
    spray(p.x, 0.6, p.z, -p.dashDx, 0.1, -p.dashDz, 1, 3, 0.4)
    if (p.dashDmg) {
      for (const e of world.enemies) {
        if (!e.active || e.dashHit === p.dashId) continue
        if (Math.hypot(e.x - p.x, e.z - p.z) < 1.6 * p.size + e.def.radius) {
          e.dashHit = p.dashId
          damageEnemy(e, 30 * p.dmgMul * massDmg(), { knock: 6, kx: -p.dashDz, kz: p.dashDx, source: 'dash' })
        }
      }
    }
    spd = 34
  }
  p.x += (vx + p.vx) * dt
  p.z += (vz + p.vz) * dt
  const fr = Math.exp(-9 * dt)
  p.vx *= fr; p.vz *= fr
  pushOutObstacles(p, pRadius())
  clampWalkable(p, pRadius())
  p.moveSpd = Math.hypot(vx, vz)
  p.walk += p.moveSpd * dt * 0.9 / Math.max(0.8, p.size * 0.8)

  // 吸收血泊
  p.absorbing = 0
  for (const pool of pools) {
    if (!pool.active) continue
    // 击杀后短暂停顿，然后整滩血被吸向玩家（与距离无关）
    if (pool.delay > 0) { pool.delay -= dt; continue }
    const rate = Math.max(30, pool.max * 1.7)
    const take = Math.min(pool.amount, rate * dt)
    pool.amount -= take
    gainBlood(take)
    p.absorbing += take
    const n = take * 1.4
    const cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0)
    if (cnt > 0) {
      const a = rand(0, TAU), r = rand(0, pool.size * 0.35)
      stream(pool.x + Math.cos(a) * r, 0.05, pool.z + Math.sin(a) * r, cnt, 2)
    }
    if (pool.amount <= 0.05) pool.active = false
    syncPool(pool)
  }

  // 血环
  if (p.orbs > 0) {
    const R = 2.5 * rangeMul() + 0.4
    for (let k = 0; k < p.orbs; k++) {
      const a = world.time * 3.2 + (k / p.orbs) * TAU
      const ox = p.x + Math.cos(a) * R, oz = p.z + Math.sin(a) * R
      for (const e of world.enemies) {
        if (!e.active || e.orbCd > 0) continue
        if (Math.hypot(e.x - ox, e.z - oz) < 0.7 + e.def.radius) {
          e.orbCd = 0.35
          damageEnemy(e, 13 * p.dmgMul * massDmg(), { knock: 3, kx: Math.cos(a + 1.57), kz: Math.sin(a + 1.57), source: 'orb' })
        }
      }
      const b = world.boss
      if (b.active && b.dashHit <= 0 && Math.hypot(b.x - ox, b.z - oz) < 0.8 + b.radius) {
        b.dashHit = 0.35
        damageBoss(13 * p.dmgMul * massDmg())
      }
    }
  }
}

const baseMaxHp = () => 120 + (world.owned.heart ?? 0) * 40 + (world.owned.giant ?? 0) * 25

function findDevour(): Enemy | null {
  const p = P()
  const R = 2.8 + 1.2 * p.size
  let best: Enemy | null = null, bestD = Infinity
  for (const e of world.enemies) {
    if (!e.active || e.state === 'drop' || e.state === 'grabbed') continue
    if (e.def.elite && e.hp / e.maxHp > 0.35 && e.state !== 'stun') continue
    if (e.def.elite && e.hp / e.maxHp > 0.5) continue
    const d = Math.hypot(e.x - p.x, e.z - p.z) - e.def.radius
    // 精英优先、然后最近
    const score = d - (e.def.elite ? 2 : 0)
    if (d < R && score < bestD) { bestD = score; best = e }
  }
  return best
}

function tryDevour() {
  const p = P()
  const R = 2.4 + 1.1 * p.size
  const b = world.boss
  if (b.active && b.state === 'execute' && Math.hypot(b.x - p.x, b.z - p.z) < R + b.radius + 1.5) {
    p.devourT = 0; p.devourDur = 2.6; p.devourBoss = true; p.devourTarget = -1
    b.state = 'devoured'; b.devourT = 0
    p.atkActive = false
    audio.devour(); audio.roar(0.9)
    slow(2.6, 0.45)
    store.set({ prompt: null })
    return
  }
  if (p.devourCd > 0) { flashPrompt(`吞噬冷却中 ${p.devourCd.toFixed(1)}s`, 0.8); audio.ui(); return }
  const best = findDevour()
  if (!best) { flashPrompt('附近没有可吞噬的目标（精英需削弱至 35% 以下）', 1.4); return }
  best.state = 'grabbed'; best.t = 0
  p.devourT = 0; p.devourDur = best.def.elite ? 0.95 : 0.55; p.devourTarget = best.id; p.devourBoss = false
  p.devourCd = DEVOUR_CD * p.cdMul
  p.atkActive = false
  p.iframe = Math.max(p.iframe, p.devourDur + 0.2)
  audio.devour()
  slow(0.25, 0.35)
}

function updateDevour(dt: number) {
  const p = P()
  p.devourT += dt
  const k = p.devourT / p.devourDur
  p.vx *= 0.8; p.vz *= 0.8
  if (p.devourBoss) {
    const b = world.boss
    b.devourT = p.devourT
    p.yaw = dampAngle(p.yaw, Math.atan2(b.x - p.x, b.z - p.z), 10, dt)
    // 巨量血流涌入
    const n = Math.floor(6 + k * 10)
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), r = rand(0, b.radius)
      stream(b.x + Math.cos(a) * r, rand(0.5, 4), b.z + Math.sin(a) * r, 1, 5)
    }
    if (Math.random() < 0.3) { spray(b.x, rand(1, 4), b.z, rand(-1, 1), 0.8, rand(-1, 1), 12, 9, 0.8); audio.squelch(Math.random() < 0.3) }
    shake(dt * 1.6)
    p.mass = Math.min(MAX_MASS + 0.6, p.mass + dt * 0.25)
    p.hp = Math.min(p.maxHp, p.hp + dt * 40)
    if (p.devourT >= p.devourDur) {
      p.devourT = -1
      b.active = false
      for (let i = 0; i < 5; i++) burst(b.x + rand(-2, 2), rand(1, 5), b.z + rand(-2, 2), 80, 16, 0.06, 0.18)
      addMist(b.x, 3, b.z, 40, 6, 3, 2)
      addWave(b.x, b.z, 22, 0.9, 3, 0.1, 0.1, 2)
      addWave(b.x, b.z, 14, 0.6, 4, 0.5, 0.3, 1)
      for (let i = 0; i < 30; i++) { const a = rand(0, TAU), r = rand(0, 12); addDecal(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, rand(1, 3.5)) }
      addPool(b.x, b.z, 80)
      audio.explosion(true); audio.squelch(true); audio.evolve()
      shake(1.2); slow(2, 0.3)
      world.zoomPunch = 1
      world.stats.devours++
      world.victoryT = 0
      // 通关：解锁下一关
      const un = store.get().unlocked
      if (world.level + 1 < LEVELS.length && world.level + 1 > un) {
        saveUnlocked(world.level + 1)
        store.set({ unlocked: world.level + 1, justUnlocked: world.level + 1 })
      }
      banner('城市已被吞噬', 'HEMOVORE', 'evolve')
    }
    return
  }
  const e = world.enemies[p.devourTarget]
  if (!e || !e.active) { p.devourT = -1; return }
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw)
  const hold = 0.9 + 0.5 * p.size
  e.x += (p.x + fx * hold - e.x) * Math.min(1, dt * 14)
  e.z += (p.z + fz * hold - e.z) * Math.min(1, dt * 14)
  e.y += ((0.6 + 0.6 * p.size) * Math.min(1, k * 3) - e.y) * Math.min(1, dt * 12)
  e.yaw = Math.atan2(p.x - e.x, p.z - e.z)
  e.flash = 0.05 + 0.1 * Math.sin(p.devourT * 40)
  const n = Math.floor(2 + k * 4)
  stream(e.x, e.y + 1.1 * e.def.scale, e.z, n, 2.5)
  if (Math.random() < 0.25) spray(e.x, e.y + 1.2, e.z, rand(-1, 1), 0.5, rand(-1, 1), 4, 4, 0.8)
  if (p.devourT >= p.devourDur) {
    p.devourT = -1
    const s = e.def.scale
    burst(e.x, e.y + 1.0 * s, e.z, e.def.elite ? 90 : 45, 11, 0.05, 0.16)
    addMist(e.x, e.y + 1.0 * s, e.z, e.def.elite ? 16 : 8, 3.5, 1.6 * s)
    for (let i = 0; i < (e.def.elite ? 10 : 5); i++) addDecal(e.x + rand(-2.5, 2.5), e.z + rand(-2.5, 2.5), rand(0.6, 1.8))
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (e.def.elite ? 0.3 : 0.1) * p.devourMul * D().heal)
    p.blood = Math.min(MAX_BLOOD, p.blood + (e.def.elite ? 45 : 18))
    p.mass = Math.min(MAX_MASS, p.mass + e.def.devourMass * p.massMul)
    dmgNum(p.x, 2.6 * p.size, p.z, p.maxHp * (e.def.elite ? 0.3 : 0.1) * p.devourMul * D().heal, 3)
    world.stats.devours++
    killEnemy(e, fx, fz, 0, true)
    audio.squelch(true)
    stop(0.07); shake(0.5)
    addWave(p.x, p.z, 4 * p.size, 0.35, 3, 0.1, 0.1, 0.8)
    // 吞噬冲击：震退周围
    for (const o of world.enemies) {
      if (!o.active) continue
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz)
      if (d < 4 * p.size) { o.vx += (dx / (d || 1)) * 12 * (1 - o.def.knockRes); o.vz += (dz / (d || 1)) * 12 * (1 - o.def.knockRes) }
    }
  }
}

// ═══════════════════════ 敌人 AI ═══════════════════════
function fireBullet(x: number, z: number, tx: number, tz: number, speed: number, dmg: number, spread = 0.04, big = false) {
  const b = world.bullets.find((q) => !q.active)
  if (!b) return
  const a = Math.atan2(tx - x, tz - z) + rand(-spread, spread)
  speed *= D().bullet
  Object.assign(b, { active: true, x: x + Math.sin(a) * 0.7, y: 1.3, z: z + Math.cos(a) * 0.7, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, life: 2.2, dmg, big })
  addGlow(b.x, 1.3, b.z, 3, 3, 3.5, 2.4, 0.8, 0.22, 0.12)
  const p = P()
  const dist = Math.hypot(x - p.x, z - p.z)
  audio.gun(clamp(0.35 - dist * 0.008, 0.08, 0.35))
}

function addHazard(x: number, z: number, r: number, delay: number, dmg: number, color: 0 | 1 = 0) {
  const h = world.hazards.find((q) => !q.active)
  if (!h) return
  Object.assign(h, { active: true, x, z, r, t: 0, delay, dmg, color })
}
function addLine(x: number, z: number, yaw: number, len: number, width: number, dur: number) {
  const l = world.lines.find((q) => !q.active)
  if (!l) return
  Object.assign(l, { active: true, x, z, yaw, len, width, t: 0, dur })
}

function updateEnemies(dt: number) {
  const p = P()
  const pr = pRadius()
  const enemies = world.enemies
  for (const e of enemies) {
    if (!e.active) continue
    const def = e.def
    e.flash -= dt; e.orbCd -= dt; e.cd -= dt / D().aggro; e.cd2 -= dt / D().aggro; e.attackAnim = Math.max(0, e.attackAnim - dt * 3)
    const dx = p.x - e.x, dz = p.z - e.z
    const dist = Math.hypot(dx, dz) || 0.001
    const nx = dx / dist, nz = dz / dist
    const toYaw = Math.atan2(dx, dz)
    let mvx = 0, mvz = 0, spd = 0
    e.t -= dt

    switch (e.state) {
      case 'drop': {
        e.y -= dt * 32
        if (e.y <= 0) {
          e.y = 0; e.state = 'recover'; e.t = 0.6
          addWave(e.x, e.z, 6, 0.45, 2.6, 1.2, 0.3, 1)
          addGlow(e.x, 0.3, e.z, 30, 10, 3, 1.4, 0.3, 0.25, 0.6, 12)
          shake(0.45); audio.explosion(false)
          if (dist < 3.5) hurtPlayer(12, e.x, e.z, 12)
          for (const o of enemies) if (o.active && o !== e && Math.hypot(o.x - e.x, o.z - e.z) < 3) { o.vx += (o.x - e.x) * 4; o.vz += (o.z - e.z) * 4 }
        }
        continue
      }
      case 'grabbed':
        continue
      case 'stagger':
        if (e.t <= 0) e.state = 'chase'
        break
      case 'stun':
        if (Math.random() < 0.1) addGlow(e.x, 2.4 * def.scale, e.z, 1, 2, 2.5, 2.2, 0.4, 0.15, 0.4)
        if (e.t <= 0) e.state = 'chase'
        break
      case 'recover':
        if (e.t <= 0) e.state = 'chase'
        break
      case 'windup':
        e.yaw = dampAngle(e.yaw, toYaw, 8, dt)
        e.attackAnim = Math.min(1, e.attackAnim + dt * 6)
        if (e.t <= 0) {
          if (e.type === 'thug') {
            e.state = 'recover'; e.t = 0.55; e.cd = rand(0.9, 1.4); e.attackAnim = 0
            if (dist < 1.9 + pr && Math.abs(angleDiff(e.yaw, toYaw)) < 1.3) hurtPlayer(def.dmg, e.x, e.z, 5)
            audio.slash(false)
          } else if (e.type === 'gunner') {
            fireBullet(e.x, e.z, p.x + p.vx * 0.15, p.z + p.vz * 0.15, 24, def.dmg)
            if (world.diff !== 'normal') {
              const a = Math.atan2(p.x - e.x, p.z - e.z)
              for (const o of [-0.22, 0.22]) fireBullet(e.x, e.z, e.x + Math.sin(a + o) * 10, e.z + Math.cos(a + o) * 10, 22, def.dmg, 0.01)
            }
            e.state = 'recover'; e.t = 0.35; e.cd = rand(1.7, 2.6); e.attackAnim = 0
          } else if (e.type === 'brute') {
            // 重砸
            e.state = 'recover'; e.t = 0.9; e.cd = rand(1.6, 2.4); e.attackAnim = 0
            addWave(e.x, e.z, 4.2, 0.35, 2.8, 1.0, 0.3, 1)
            addGlow(e.x, 0.3, e.z, 20, 8, 3, 1.3, 0.3, 0.2, 0.5, 10)
            shake(0.35); audio.explosion(false)
            if (dist < 3.6 + pr) hurtPlayer(def.dmg * 0.75, e.x, e.z, 14)
          } else if (e.type === 'hunter') {
            e.state = 'recover'; e.t = 0.3; e.burstLeft = 3; e.cd = rand(2.0, 2.8); e.attackAnim = 0
          }
        }
        break
      case 'chargeWind':
        e.attackAnim = Math.min(1, e.attackAnim + dt * 3)
        if (Math.random() < 0.4) addGlow(e.x, 1.8, e.z, 1, 3, 3, 1, 0.2, 0.2, 0.3)
        if (e.t <= 0) { e.state = 'charge'; e.t = 1.05; audio.roar(1.3) }
        break
      case 'charge': {
        mvx = e.dx * 19; mvz = e.dz * 19
        if (Math.random() < 0.7) addMist(e.x, 0.3, e.z, 1, 0.5, 0.9, 0.4)
        if (dist < def.radius * def.scale * 0.8 + pr && p.iframe <= 0) {
          hurtPlayer(def.dmg, e.x - e.dx, e.z - e.dz, 20)
          e.state = 'recover'; e.t = 0.8; e.attackAnim = 0
        }
        if (e.t <= 0) { e.state = 'recover'; e.t = 0.7; e.attackAnim = 0 }
        break
      }
      case 'chase': {
        e.yaw = dampAngle(e.yaw, toYaw, 7, dt)
        spd = def.speed
        if (e.type === 'thug') {
          mvx = nx; mvz = nz
          if (dist < 1.45 + pr && e.cd <= 0) { e.state = 'windup'; e.t = 0.38 }
          else if (dist > 3 + pr && dist < 6 + pr && e.cd <= 0 && Math.random() < dt * 0.9) {
            // 扑击：地面红线提示，0.45s 后高速前扑
            e.state = 'lungeWind'; e.t = 0.45; e.dx = nx; e.dz = nz; e.yaw = toYaw; e.cd = rand(2.2, 3.2)
            addLine(e.x, e.z, toYaw, 5.5, 0.45, 0.45)
          }
        } else if (e.type === 'bomber') {
          mvx = nx; mvz = nz
          if (dist < 2.4 + pr) {
            e.state = 'fuse'; e.t = 0.8
            addHazard(e.x, e.z, 3.6, 0.8, 0, 1)
            audio.ui()
          }
        } else if (e.type === 'gunner') {
          if (dist > 14) { mvx = nx; mvz = nz }
          else if (dist < 8) { mvx = -nx; mvz = -nz; spd *= 0.9 }
          else { mvx = -nz * e.strafe; mvz = nx * e.strafe; spd *= 0.55 }
          if (Math.random() < dt * 0.4) e.strafe *= -1
          if (e.cd <= 0 && dist < 22) { e.state = 'windup'; e.t = 0.5; addLine(e.x, e.z, toYaw, Math.min(dist, 22), 0.12, 0.5) }
        } else if (e.type === 'brute') {
          mvx = nx; mvz = nz
          if (dist < 3.4 + pr && e.cd <= 0) {
            e.state = 'windup'; e.t = 0.75
            addHazard(e.x, e.z, 4.0, 0.75, 0, 1)
          } else if (dist < 17 && dist > 5 && e.cd2 <= 0) {
            e.state = 'chargeWind'; e.t = 0.9; e.cd2 = rand(5, 7)
            e.dx = nx; e.dz = nz; e.yaw = toYaw
            addLine(e.x, e.z, toYaw, 20, def.radius * def.scale * 1.1, 0.9)
          }
        } else if (e.type === 'hunter') {
          if (dist > 11) { mvx = nx; mvz = nz }
          else if (dist < 6.5) { mvx = -nx; mvz = -nz }
          else { mvx = -nz * e.strafe; mvz = nx * e.strafe; spd *= 0.7 }
          if (Math.random() < dt * 0.6) e.strafe *= -1
          // 玩家攻击贴近时闪避
          if (p.atkActive && dist < 4 && e.cd2 > 1.5 && Math.random() < dt * 6) {
            e.state = 'dodge'; e.t = 0.22; e.dx = -nx * 0.6 - nz * e.strafe; e.dz = -nz * 0.6 + nx * e.strafe
            addMist(e.x, 1, e.z, 2, 1, 1, 0.4)
          } else if (e.cd2 <= 0 && dist < 20) {
            // 榴弹
            e.cd2 = rand(4, 5.5)
            addHazard(p.x + p.vx * 0.3, p.z + p.vz * 0.3, 3.2, 1.15, def.dmg * 2)
            e.attackAnim = 1
          } else if (e.cd <= 0 && dist < 18) {
            e.state = 'windup'; e.t = 0.35; addLine(e.x, e.z, toYaw, Math.min(dist, 18), 0.1, 0.35)
          }
        }
        break
      }
      case 'dodge':
        mvx = e.dx * 16; mvz = e.dz * 16
        if (e.t <= 0) e.state = 'chase'
        break
      case 'lungeWind':
        e.attackAnim = Math.min(1, e.attackAnim + dt * 3)
        if (e.t <= 0) { e.state = 'lunge'; e.t = 0.3; e.lungeHit = true }
        break
      case 'lunge':
        mvx = e.dx * 17; mvz = e.dz * 17
        if (e.lungeHit && dist < 1.3 + pr) { e.lungeHit = false; hurtPlayer(def.dmg * 1.4, e.x, e.z, 9) }
        if (e.t <= 0) { e.state = 'recover'; e.t = 0.6; e.attackAnim = 0; e.lungeHit = false }
        break
      case 'fuse': {
        // 闪烁 + 冒火花，倒计时结束自爆
        e.flash = Math.sin(e.t * 40) > 0 ? 0.05 : 0
        if (Math.random() < 0.5) addGlow(e.x, 1.6, e.z, 1, 3, 3.5, 1.6, 0.2, 0.25, 0.3, 4)
        if (e.t <= 0) {
          addWave(e.x, e.z, 4.2, 0.35, 3, 1.4, 0.2, 1.2)
          addGlow(e.x, 0.6, e.z, 40, 11, 3, 1.5, 0.3, 0.35, 0.6, 10)
          addMist(e.x, 1, e.z, 6, 3, 1.6)
          audio.explosion(false); shake(0.4)
          if (dist < 3.6 + pr * 0.4) hurtPlayer(def.dmg, e.x, e.z, 16)
          for (const o of enemies) {
            if (!o.active || o === e) continue
            const ox = o.x - e.x, oz = o.z - e.z, od = Math.hypot(ox, oz)
            if (od < 3.6 + o.def.radius) damageEnemy(o, 40, { knock: 12, kx: ox / (od || 1), kz: oz / (od || 1), noNum: true })
          }
          killEnemy(e, 0, 0, 0, true)
          burst(e.x, 1, e.z, 40, 10)
          continue
        }
        break
      }
    }
    // 猎杀者三连发
    if (e.burstLeft > 0 && e.state !== 'stun' && e.state !== 'stagger') {
      e.burstT -= dt
      if (e.burstT <= 0) {
        fireBullet(e.x, e.z, p.x + p.vx * 0.2, p.z + p.vz * 0.2, 30, def.dmg, 0.06)
        e.burstLeft--
        e.burstT = 0.11
      }
    }

    // 运动积分
    const raw = e.state === 'charge' || e.state === 'dodge' || e.state === 'lunge'
    const vx = raw ? mvx : mvx * spd
    const vz = raw ? mvz : mvz * spd
    e.x += (vx + e.vx) * dt
    e.z += (vz + e.vz) * dt
    const fr = Math.exp(-7 * dt)
    e.vx *= fr; e.vz *= fr
    e.moveSpd = Math.hypot(vx, vz)
    e.walk += e.moveSpd * dt * 1.1
    const r = def.radius
    const hitObs = pushOutObstacles(e, r)
    // 只在广场+大道外圈的出生区域外才强制约束，让敌人可以从大道深处走进来
    const hitWall = clampWalkable(e, r)
    if (e.state === 'charge' && (hitObs || hitWall)) {
      e.state = 'stun'; e.t = 1.8
      shake(0.5); audio.explosion(false)
      addGlow(e.x, 1.5, e.z, 25, 8, 3, 2.2, 0.8, 0.2, 0.5, 10)
      flashPrompt('处刑者撞墙眩晕——趁现在！', 1.3)
    }
  }

  // 分离（避免挤成一团）+ 玩家推挤
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i]
    if (!a.active || a.state === 'grabbed' || a.state === 'drop') continue
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j]
      if (!b.active || b.state === 'grabbed' || b.state === 'drop') continue
      const dx = b.x - a.x, dz = b.z - a.z
      const rr = a.def.radius + b.def.radius
      const d2 = dx * dx + dz * dz
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2), push = (rr - d) * 0.5
        const wa = a.def.elite && !b.def.elite ? 0.2 : 1, wb = b.def.elite && !a.def.elite ? 0.2 : 1
        a.x -= (dx / d) * push * wa; a.z -= (dz / d) * push * wa
        b.x += (dx / d) * push * wb; b.z += (dz / d) * push * wb
      }
    }
    const dx = a.x - p.x, dz = a.z - p.z
    const rr = a.def.radius + pr
    const d2 = dx * dx + dz * dz
    if (d2 < rr * rr && d2 > 1e-6 && !p.dead) {
      const d = Math.sqrt(d2), push = rr - d
      const w = a.def.elite ? 0.5 : 0.85
      a.x += (dx / d) * push * w; a.z += (dz / d) * push * w
      p.x -= (dx / d) * push * (1 - w); p.z -= (dz / d) * push * (1 - w)
    }
    const b = world.boss
    if (b.active) {
      const bx = a.x - b.x, bz = a.z - b.z, br = a.def.radius + b.radius
      const bd2 = bx * bx + bz * bz
      if (bd2 < br * br && bd2 > 1e-6) { const d = Math.sqrt(bd2); a.x += (bx / d) * (br - d); a.z += (bz / d) * (br - d) }
    }
  }
}

// ═══════════════════════ Boss ═══════════════════════
function updateBoss(dt: number) {
  const b = world.boss
  if (!b.active) return
  const p = P()
  b.flash -= dt; b.dashHit -= dt
  b.t += dt
  const dx = p.x - b.x, dz = p.z - b.z
  const dist = Math.hypot(dx, dz) || 0.001
  const toYaw = Math.atan2(dx, dz)
  const rage = b.phase === 2 ? 1.3 : 1
  b.moveSpd = 0
  b.attackAnim = Math.max(0, b.attackAnim - dt * 2)

  // 召唤
  if (!b.summon70 && b.hp < b.maxHp * 0.72 && b.state === 'chase') { b.summon70 = true; b.state = 'summon'; b.t = 0 }
  if (!b.summon40 && b.hp < b.maxHp * 0.38 && b.state === 'chase') { b.summon40 = true; b.state = 'summon'; b.t = 0 }

  switch (b.state) {
    case 'intro':
      b.y = Math.max(0, 40 - b.t * 40)
      if (b.y <= 0 && b.t < 1.2) {
        b.t = 1.2
        addWave(b.x, b.z, 16, 0.7, 3, 2, 3, 2)
        addGlow(b.x, 0.5, b.z, 80, 16, 2, 2.5, 3, 0.35, 1, 10)
        for (let i = 0; i < 12; i++) addDecal(b.x + rand(-5, 5), b.z + rand(-5, 5), 0.01)
        shake(1.2); audio.explosion(true); audio.roar(0.7)
        if (dist < 6) hurtPlayer(20, b.x, b.z, 20)
      }
      if (b.t > 2.8) { b.state = 'chase'; b.cd = 1.2 }
      break
    case 'chase': {
      b.yaw = dampAngle(b.yaw, toYaw, 3, dt)
      b.cd -= dt * rage
      if (dist > 5) {
        const sp = 3.6 * rage
        b.x += (dx / dist) * sp * dt; b.z += (dz / dist) * sp * dt
        b.moveSpd = sp
      }
      if (b.cd <= 0) {
        const opts: string[] = []
        if (dist < 9) opts.push('slam', 'slam')
        opts.push('beam')
        if (b.phase === 2 || dist > 10) opts.push('missiles')
        if (b.phase === 2 && dist > 7) opts.push('charge', 'charge')
        let a = pick(opts)
        if (a === b.lastAtk && opts.length > 1) a = pick(opts)
        b.lastAtk = a
        b.t = 0
        if (a === 'slam') {
          b.state = 'slamWind'
          const fx = Math.sin(toYaw), fz = Math.cos(toYaw)
          b.yaw = toYaw
          b.dx = b.x + fx * 4.5; b.dz = b.z + fz * 4.5
          addHazard(b.dx, b.dz, 5.2, 1.0 / rage, 0, 1)
        } else if (a === 'beam') {
          b.state = 'beamWind'
          const side = Math.random() < 0.5 ? -1 : 1
          b.beamFrom = toYaw - 1.1 * side; b.beamTo = toYaw + 1.1 * side
          b.beamYaw = b.beamFrom
          addLine(b.x, b.z, b.beamFrom, 34, 0.25, 0.85 / rage)
        } else if (a === 'missiles') {
          b.state = 'missiles'
          b.missileLeft = b.phase === 2 ? 14 : 9; b.missileT = 0.5
          audio.roar(1.1)
        } else {
          b.state = 'chargeWind'
          b.dx = dx / dist; b.dz = dz / dist; b.yaw = toYaw
          addLine(b.x, b.z, toYaw, 30, b.radius * 1.6, 1.0)
        }
      }
      break
    }
    case 'slamWind':
      b.attackAnim = Math.min(1, b.t / (1.0 / rage))
      if (b.t >= 1.0 / rage) {
        b.state = 'recover'; b.t = 0; b.cd = 1.5
        addWave(b.dx, b.dz, 6, 0.3, 3, 2.2, 3, 1.5)
        addGlow(b.dx, 0.3, b.dz, 50, 14, 2.5, 2.2, 3, 0.3, 0.7, 12)
        shake(0.9); audio.explosion(true)
        if (Math.hypot(p.x - b.dx, p.z - b.dz) < 5.2 + pRadius() * 0.5) hurtPlayer(30, b.dx, b.dz, 18)
        // 扩散冲击环
        const w = world.dwaves.find((q) => !q.active)
        if (w) Object.assign(w, { active: true, x: b.dx, z: b.dz, r: 5, speed: 15, maxR: 22, dmg: 14, hit: false })
        if (b.phase === 2) {
          // 狂暴：追加一次较慢的冲击环
          const w2 = world.dwaves.find((q) => !q.active)
          if (w2) Object.assign(w2, { active: true, x: b.dx, z: b.dz, r: 1, speed: 9, maxR: 18, dmg: 14, hit: false })
        }
      }
      break
    case 'beamWind':
      b.yaw = dampAngle(b.yaw, b.beamFrom, 8, dt)
      if (Math.random() < 0.5) addGlow(b.x + Math.sin(b.yaw) * 2, 3.5, b.z + Math.cos(b.yaw) * 2, 1, 3, 2, 2.5, 3.5, 0.3, 0.3)
      if (b.t >= 0.85 / rage) { b.state = 'beam'; b.t = 0; audio.roar(1.6) }
      break
    case 'beam': {
      const dur = 1.9 / rage
      const k = Math.min(1, b.t / dur)
      b.beamYaw = b.beamFrom + (b.beamTo - b.beamFrom) * (k * k * (3 - 2 * k))
      b.yaw = b.beamYaw
      const ex = b.x + Math.sin(b.beamYaw) * 34, ez = b.z + Math.cos(b.beamYaw) * 34
      b.beamTick -= dt
      if (distToSegment(p.x, p.z, b.x, b.z, ex, ez) < 1.1 + pRadius() * 0.6 && b.beamTick <= 0) {
        if (hurtPlayer(13, b.x, b.z, 8)) b.beamTick = 0.25
      }
      // 光束沿途火花与焦痕
      const r = rand(3, 30)
      addGlow(b.x + Math.sin(b.beamYaw) * r, 0.3, b.z + Math.cos(b.beamYaw) * r, 2, 5, 2, 2.6, 3.5, 0.25, 0.4, 8)
      // 光束也会烧伤小怪
      for (const e of world.enemies) {
        if (e.active && distToSegment(e.x, e.z, b.x, b.z, ex, ez) < 1.2 && Math.random() < dt * 4) damageEnemy(e, 15, { knock: 4, kx: Math.cos(b.beamYaw), kz: -Math.sin(b.beamYaw), noNum: true })
      }
      if (b.t >= dur) { b.state = 'recover'; b.t = 0; b.cd = 1.2 }
      break
    }
    case 'missiles':
      b.missileT -= dt
      b.attackAnim = 0.6
      if (b.missileT <= 0 && b.missileLeft > 0) {
        b.missileLeft--
        b.missileT = 0.13
        const lead = b.missileLeft % 3 === 0
        const tx = lead ? p.x + p.vx * 0.5 : p.x + rand(-8, 8)
        const tz = lead ? p.z + p.vz * 0.5 : p.z + rand(-8, 8)
        addHazard(tx, tz, 2.9, 1.15, 17)
        addGlow(b.x, 5.5, b.z, 4, 6, 3, 1.5, 0.4, 0.3, 0.4)
        audio.gun(0.2)
      }
      if (b.missileLeft <= 0 && b.missileT <= -0.6) { b.state = 'recover'; b.t = 0; b.cd = 1.0 }
      break
    case 'chargeWind':
      b.attackAnim = Math.min(1, b.t)
      if (b.t >= 1.0) { b.state = 'charge'; b.t = 0; audio.roar(1) }
      break
    case 'charge': {
      b.x += b.dx * 26 * dt; b.z += b.dz * 26 * dt
      b.moveSpd = 26
      if (Math.random() < 0.8) addMist(b.x, 0.5, b.z, 1, 1, 2, 0.5)
      if (dist < b.radius + pRadius()) hurtPlayer(30, b.x - b.dx, b.z - b.dz, 24)
      for (const e of world.enemies) {
        if (e.active && Math.hypot(e.x - b.x, e.z - b.z) < b.radius + e.def.radius) damageEnemy(e, 60, { knock: 18, kx: b.dz, kz: -b.dx, noNum: true })
      }
      const before = { x: b.x, z: b.z }
      const hitW = clampWalkable(before, b.radius) || pushOutObstacles(before, b.radius)
      b.x = before.x; b.z = before.z
      if (hitW) {
        b.state = 'stun'; b.t = 0.8 // 撞墙眩晕（较短）
        shake(1); audio.explosion(true)
        addGlow(b.x, 2, b.z, 40, 10, 3, 2.2, 0.8, 0.3, 0.6, 10)
        flashPrompt('净化者撞墙——反击！')
      } else if (b.t > 1.2) { b.state = 'recover'; b.t = 0; b.cd = 1 }
      break
    }
    case 'stun':
      if (Math.random() < 0.15) addGlow(b.x, 3.2 * b.scale * 0.7, b.z, 1, 2, 2.5, 2.2, 0.4, 0.3, 0.5)
      if (b.t >= 3.2) { b.state = 'chase'; b.cd = 0.8 }
      break
    case 'summon':
      b.attackAnim = 1
      if (b.t > 0.2 && b.t - dt <= 0.2) {
        audio.roar(0.8); shake(0.5)
        addWave(b.x, b.z, 12, 0.6, 2, 2, 3, 1)
        const list: EnemyType[] = b.summon40 ? ['thug', 'thug', 'bomber', 'bomber', 'gunner', 'gunner', 'hunter'] : ['thug', 'thug', 'thug', 'bomber', 'gunner', 'gunner']
        for (const t of list) {
          const e = spawnEnemy(t, false)
          if (e && t === 'hunter') { e.hp = e.maxHp = 140 }
        }
        flashPrompt('净化者呼叫增援——吞噬它们回血', 1.6)
      }
      if (b.t > 1.4) { b.state = 'chase'; b.cd = 0.8 }
      break
    case 'rage':
      b.attackAnim = 1
      if (Math.random() < 0.5) addGlow(b.x, 3, b.z, 2, 8, 3, 0.4, 0.2, 0.3, 0.5)
      if (b.t > 1.6) { b.state = 'chase'; b.cd = 0.4 }
      break
    case 'recover':
      b.attackAnim = Math.max(0, b.attackAnim - dt)
      if (b.t > 0.7) b.state = 'chase'
      break
    case 'execute':
      if (Math.random() < 0.3) spray(b.x, 2.5, b.z, rand(-1, 1), 0.6, rand(-1, 1), 3, 3, 0.5)
      if (dist < 6 + b.radius) flashPrompt('按 F 吞噬净化者', 0.25)
      break
    case 'devoured':
      break
  }
  // 与玩家碰撞
  if (b.state !== 'devoured') {
    const rr = b.radius + pRadius()
    if (dist < rr) {
      p.x = b.x + (dx / dist) * rr; p.z = b.z + (dz / dist) * rr
    }
    const pos = { x: b.x, z: b.z }
    clampWalkable(pos, b.radius); pushOutObstacles(pos, b.radius)
    b.x = pos.x; b.z = pos.z
    b.walk += b.moveSpd * dt * 0.35
  }
}

// ═══════════════════════ 投射物 / 地面危险 ═══════════════════════
function updateProjectiles(dt: number) {
  const p = P()
  const pr = pRadius()
  for (const b of world.bullets) {
    if (!b.active) continue
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt
    if (b.life <= 0 || pointInObstacle(b.x, b.z) || Math.abs(b.x) > 70 || Math.abs(b.z) > 70) {
      b.active = false
      addGlow(b.x, b.y, b.z, 4, 4, 3, 2, 0.5, 0.15, 0.25, 8)
      continue
    }
    if (Math.hypot(b.x - p.x, b.z - p.z) < pr + 0.25) {
      b.active = false
      hurtPlayer(b.dmg, b.x - b.vx * 0.1, b.z - b.vz * 0.1, 3)
    }
  }
  for (const s of world.spears) {
    if (!s.active) continue
    s.life -= dt
    const step = s.speed * dt
    s.x += s.dx * step; s.z += s.dz * step
    if (Math.random() < 0.7) spray(s.x, s.y, s.z, -s.dx, 0, -s.dz, 1, 2, 0.3, 0.03, 0.06)
    addGlow(s.x, s.y, s.z, 1, 0.5, 2.5, 0.05, 0.05, 0.35, 0.18)
    for (const e of world.enemies) {
      if (!e.active || s.hits.includes(e.id)) continue
      if (Math.hypot(e.x - s.x, e.z - s.z) < 0.7 + e.def.radius * e.def.scale) {
        s.hits.push(e.id)
        const c = crit()
        damageEnemy(e, s.dmg * (c ? 1.8 : 1), { knock: 7, kx: s.dx, kz: s.dz, crit: c, source: 'spear' })
        audio.hit(false)
        stop(0.02)
      }
    }
    const b = world.boss
    if (b.active && !s.bossHit && Math.hypot(b.x - s.x, b.z - s.z) < b.radius + 0.6) {
      s.bossHit = true
      damageBoss(s.dmg)
      audio.hit(false)
    }
    const pos = { x: s.x, z: s.z }
    const out = clampWalkable(pos, 0.1) || pointInObstacle(s.x, s.z)
    if (s.life <= 0 || out) {
      s.active = false
      burst(s.x, s.y, s.z, 14, 6)
      if (P().spearBoom) {
        const bm = world.booms.find((q) => !q.active)
        if (bm) Object.assign(bm, { active: true, x: s.x, z: s.z, r: 3.2, dmg: s.dmg * 0.8, delay: 0, fire: false })
      }
    }
  }
  // 血爆 / 尸爆
  for (const bm of world.booms) {
    if (!bm.active) continue
    bm.delay -= dt
    if (bm.delay > 0) continue
    bm.active = false
    burst(bm.x, 0.8, bm.z, 30, 9)
    addMist(bm.x, 0.8, bm.z, 5, 3, 1.4)
    addWave(bm.x, bm.z, bm.r * 1.2, 0.3, 3, 0.1, 0.1, 0.8)
    audio.squelch(true)
    shake(0.15)
    if (bm.fire) {
      addGlow(bm.x, 0.6, bm.z, 36, 11, 3, 1.5, 0.3, 0.35, 0.6, 10)
      audio.explosion(false)
      if (Math.hypot(P().x - bm.x, P().z - bm.z) < bm.r * 0.75) hurtPlayer(14, bm.x, bm.z, 12)
    }
    for (const e of world.enemies) {
      if (!e.active) continue
      const dx = e.x - bm.x, dz = e.z - bm.z, d = Math.hypot(dx, dz)
      if (d < bm.r + e.def.radius) damageEnemy(e, bm.dmg, { knock: 9, kx: dx / (d || 1), kz: dz / (d || 1), source: 'boom' })
    }
    const b = world.boss
    if (b.active && Math.hypot(b.x - bm.x, b.z - bm.z) < bm.r + b.radius) damageBoss(bm.dmg * 0.6)
  }
  // 地面危险区（榴弹 / 导弹 / 重砸提示）
  for (const h of world.hazards) {
    if (!h.active) continue
    h.t += dt
    if (h.t >= h.delay) {
      h.active = false
      if (h.dmg <= 0) continue // 纯提示
      addWave(h.x, h.z, h.r * 1.15, 0.3, 3, 1.3, 0.3, 1)
      addGlow(h.x, 0.4, h.z, 26, 9, 3, 1.4, 0.3, 0.3, 0.6, 9)
      addMist(h.x, 0.5, h.z, 2, 1.5, 1.6, 0.8)
      audio.explosion(false); shake(0.25)
      if (Math.hypot(p.x - h.x, p.z - h.z) < h.r + pRadius() * 0.4) hurtPlayer(h.dmg, h.x, h.z, 12)
      for (const e of world.enemies) {
        if (!e.active) continue
        const dx = e.x - h.x, dz = e.z - h.z, d = Math.hypot(dx, dz)
        if (d < h.r + e.def.radius) damageEnemy(e, 30, { knock: 10, kx: dx / (d || 1), kz: dz / (d || 1), noNum: true })
      }
    }
  }
  for (const l of world.lines) if (l.active && (l.t += dt) >= l.dur) l.active = false
  for (const w of world.dwaves) {
    if (!w.active) continue
    w.r += w.speed * dt
    if (w.r > w.maxR) { w.active = false; continue }
    const d = Math.hypot(p.x - w.x, p.z - w.z)
    if (!w.hit && Math.abs(d - w.r) < 0.8 + pRadius() * 0.4) { if (hurtPlayer(w.dmg, w.x, w.z, 10)) w.hit = true }
  }
}

function updateCorpses(dt: number) {
  for (const c of world.corpses) {
    if (!c.active) continue
    c.t += dt
    if (!c.landed) {
      c.vy -= 24 * dt
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt
      c.pitch = Math.max(-Math.PI / 2, c.pitch - dt * 7)
      const pos = { x: c.x, z: c.z }
      if (clampWalkable(pos, 0.4) || pushOutObstacles(pos, 0.4)) { c.vx *= -0.3; c.vz *= -0.3; c.x = pos.x; c.z = pos.z }
      if (c.y <= 0 && c.vy < 0) {
        c.y = 0
        if (Math.abs(c.vy) > 6) { c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; burst(c.x, 0.2, c.z, 4, 3) }
        else { c.landed = true; c.pitch = -Math.PI / 2; addDecal(c.x, c.z, rand(1, 1.8) * c.scale) }
      }
    }
    if (c.t > 5) c.y -= dt * 0.3
    if (c.t > 8.5) c.active = false
  }
}

// ═══════════════════════ 波次推进 ═══════════════════════
function updateSpawning(dt: number) {
  if (world.bossWave) return
  if (world.waveIdx < 0) return
  const w = WAVES_()[world.waveIdx]
  world.spawnT -= dt
  if (world.queue.length && world.spawnT <= 0 && aliveWaveEnemies() < w.maxAlive) {
    const t = world.queue.shift()!
    spawnEnemy(t)
    world.spawnT = w.interval * rand(0.6, 1.3)
  }
  if (world.killsLeft <= 0 && world.queue.length === 0 && world.betweenT < 0) {
    world.betweenT = 0
    banner('清场', world.waveIdx + 1 < WAVES_().length ? '选择一份血之馈赠' : '有什么东西从天而降……', 'clear')
  }
  if (world.betweenT >= 0) {
    world.betweenT += dt
    if (world.betweenT > 2.2) {
      world.betweenT = -1
      store.set({ choices: rollChoices() })
      setPhase('upgrade')
      audio.ui()
    }
  }
}

// ═══════════════════════ 主循环 ═══════════════════════
export function step(realDt: number) {
  world.realTime += realDt
  if (world.phase !== 'playing' && world.phase !== 'dead' && world.phase !== 'victory') return
  // 时间缩放：顿帧 + 慢动作
  let scale = 1
  if (world.hitstop > 0) { world.hitstop -= realDt; scale = 0.04 }
  else if (world.slowT > 0) { world.slowT -= realDt; scale = world.slowF }
  if (world.slowT <= 0) world.slowF = 1
  const dt = Math.min(realDt, 1 / 30) * scale
  world.time += dt
  if (world.phase === 'playing') world.stats.time += dt

  updatePlayer(dt)
  updateEnemies(dt)
  updateBoss(dt)
  updateProjectiles(dt)
  updateCorpses(dt)
  if (world.phase === 'playing') updateSpawning(dt)

  const p = P()
  updateFx(dt, p.x, 1.2 * p.size, p.z, 0.7 * p.size)
  for (const d of world.dmgNums) d.t += realDt

  world.comboT -= dt
  if (world.comboT <= 0) world.combo = 0
  world.shake = Math.max(0, world.shake - realDt * 1.8)
  const kd = Math.exp(-12 * realDt)
  world.kickX *= kd; world.kickZ *= kd
  world.zoomPunch = Math.max(0, world.zoomPunch - realDt * 1.2)
  world.stats.maxMass = Math.max(world.stats.maxMass, p.mass)
  if (world.promptT > 0) { world.promptT -= realDt; if (world.promptT <= 0) world.prompt = null }

  // 低血心跳
  if (!p.dead && p.hp / p.maxHp < 0.3) { world.heartT -= realDt; if (world.heartT <= 0) { audio.heartbeat(); world.heartT = 0.9 } }

  if (world.deadT >= 0) { world.deadT += realDt; if (world.deadT > 2.2 && world.phase === 'playing') { audio.stopMusic(); setPhase('dead') } }
  if (world.victoryT >= 0) { world.victoryT += realDt; if (world.victoryT > 3.2 && world.phase === 'playing') { audio.stopMusic(); setPhase('victory') } }

  // 10Hz 推送 UI
  world.uiT -= realDt
  if (world.uiT <= 0) { world.uiT = 0.1; pushUI() }
}

function pushUI() {
  const p = P()
  const b = world.boss
  let prompt = world.prompt
  if (!prompt && p.devourT < 0 && !p.dead) {
    // 可吞噬提示
    const R = 2.4 + 1.1 * p.size
    for (const e of world.enemies) {
      if (!e.active || e.state === 'drop') continue
      const ok = !e.def.elite || e.hp / e.maxHp <= 0.35 || (e.state === 'stun' && e.hp / e.maxHp <= 0.5)
      if (e.def.elite && ok && Math.hypot(e.x - p.x, e.z - p.z) < R + e.def.radius) { prompt = `按 F 吞噬「${e.def.name}」`; break }
    }
  }
  store.set({
    hp: p.hp, maxHp: p.maxHp, blood: p.blood, mass: p.mass, form: p.form,
    wave: world.waveIdx + 1, waveTotal: WAVES_().length + 1,
    killsLeft: Math.max(0, world.killsLeft), kills: world.stats.kills,
    combo: world.combo, comboT: world.comboT,
    dashReady: clamp(1 - p.dashCd / (DASH_CD * p.dashCdMul), 0, 1),
    cds: {
      spear: [Math.max(0, p.spearCd), SPEAR_CD * p.cdMul],
      nova: [Math.max(0, p.novaCd), NOVA_CD * p.cdMul],
      devour: [Math.max(0, p.devourCd), DEVOUR_CD * p.cdMul],
      dash: [Math.max(0, p.dashCd), DASH_CD * p.dashCdMul],
    },
    stunned: p.stunT > 0,
    boss: b.active ? { name: '净化者 · 零号', hp: b.hp, maxHp: b.maxHp, poise: b.poise / b.poiseMax, phase: b.phase, stunned: b.state === 'stun' } : null,
    prompt,
    stats: { ...world.stats },
  })
}

export const devAPI = {
  skipWave() {
    for (const e of world.enemies) if (e.active) killEnemy(e, 1, 0, 5, false)
    world.queue = []; world.killsLeft = 0
  },
  bossNow() { world.waveIdx = WAVES_().length - 1; world.queue = []; world.killsLeft = 0; for (const e of world.enemies) e.active = false },
}
