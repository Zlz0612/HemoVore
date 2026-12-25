// 核心玩法模拟。所有实体预分配为对象池，每帧原地更新。
import {
  DASH_CD, DEVOUR_CD, DIFFS, ENEMIES, EVOLVE, FORM_CD, NOVA_CD, SPEAR_CD, type Difficulty, MAX_BLOOD, MAX_MASS, NOVA_COST, SPEAR_COST, UPGRADES, LAST_LEVEL, LEVELS, saveUnlocked, type DiffDef,
  type EnemyDef, type EnemyType, type UpgradeDef,
} from './config'
import { ARENA, PYLONS, clampWalkable, isWalkable, losClear, pathClear, pointInObstacle, pushOutObstacles, randomPlazaPoint, setArena } from './arena'
import { buildNav, flowDir, updateNav } from './nav'
import { WEAPONS, refineMul, type AttackDef, type WeaponDef, type WeaponId } from './weapons'
import { FIRST_CLEAR_TICKETS, cloneMeta, saveMeta } from './meta'
import {
  addDecal, addGlow, addMist, addPool, addSlash, addSpike, addUlt, addWave, burst, pools, resetFx, spray, stream, syncPool, updateFx,
} from './fx'
import { audio } from './audio'
import { down, hit, input } from './input'
import { updateTurn } from './turn'
import { angleDiff, clamp, dampAngle, distToSegment, pick, rand, shuffle, TAU } from './math'
import { store, type Phase } from './store'
import { THEME } from '../theme'

const TX = THEME.world
const FX = THEME.colors.fx

// ═══════════════════════ 类型 ═══════════════════════
type EState = 'lungeWind' | 'lunge' | 'fuse' | 'chase' | 'windup' | 'strike' | 'recover' | 'charge' | 'chargeWind' | 'stun' | 'stagger' | 'grabbed' | 'drop' | 'shoot' | 'dodge'
export interface Enemy {
  id: number; active: boolean; type: EnemyType; def: EnemyDef
  x: number; z: number; y: number; vx: number; vz: number; yaw: number
  hp: number; maxHp: number; state: EState; t: number; cd: number; cd2: number
  flash: number; walk: number; moveSpd: number; swingHit: number; dashHit: number
  strafe: number; dx: number; dz: number; burstLeft: number; burstT: number; lungeHit: boolean; orbCd: number; wave: boolean; attackAnim: number
  bleed: number; bleedT: number; bleedAcc: number; sx: number; sz: number; los: boolean; losT: number; clear: boolean
}
export interface Corpse { active: boolean; type: EnemyType; x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number; t: number; scale: number; landed: boolean }
export interface Bullet { active: boolean; x: number; y: number; z: number; vx: number; vz: number; life: number; dmg: number; big: boolean }
export interface Hazard { active: boolean; x: number; z: number; r: number; t: number; delay: number; dmg: number; color: 0 | 1
  /** 谁放的，只给渲染层画下落物用，不参与判定：0 其他 1 猎杀者的榴弹 2 首领的导弹 */
  src: 0 | 1 | 2 | 3 }
export interface TLine { active: boolean; x: number; z: number; yaw: number; len: number; width: number; t: number; dur: number }
/** 玩家投射物：0 血矛 1 血弹（血噬炮） 2 回旋血镰 */
export interface Spear { active: boolean; kind: 0 | 1 | 2; x: number; y: number; z: number; dx: number; dz: number; speed: number; life: number; dmg: number; hits: number[]; bossHit: boolean; pierce: number; back: boolean; t: number }
export interface Coin { active: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; value: number; spin: number }
interface Boom { active: boolean; x: number; z: number; r: number; dmg: number; delay: number; fire?: boolean }
interface DangerWave { active: boolean; x: number; z: number; r: number; speed: number; maxR: number; dmg: number; hit: boolean }
export interface DmgNum { x: number; y: number; z: number; v: number; t: number; kind: 0 | 1 | 2 | 3 } // 0 普通 1 暴击 2 玩家受伤 3 治疗

type BState = 'intro' | 'chase' | 'slamWind' | 'slam' | 'beamWind' | 'beam' | 'missiles' | 'chargeWind' | 'charge' | 'stun' | 'summon' | 'recover' | 'execute' | 'devoured' | 'rage'

const MAX_ENEMIES = 64
const MAX_CORPSES = 48

const mkEnemy = (id: number): Enemy => ({
  id, active: false, type: 'thug', def: ENEMIES.thug, x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, hp: 1, maxHp: 1,
  state: 'chase', t: 0, cd: 0, cd2: 0, flash: 0, walk: 0, moveSpd: 0, swingHit: -1, dashHit: -1, strafe: 1, dx: 0, dz: 0,
  burstLeft: 0, burstT: 0, lungeHit: false, orbCd: 0, wave: true, attackAnim: 0, bleed: 0, bleedT: 0, bleedAcc: 0, sx: 0, sz: 0, los: true, losT: 0, clear: true,
})

const mkPlayer = () => ({
  x: 0, z: 0, vx: 0, vz: 0, yaw: Math.PI, hp: 120, maxHp: 120, blood: 30, mass: 1, size: 1,
  weapon: 'claw' as WeaponId, slot: 0, loadout: ['claw', 'blade'] as WeaponId[], weaponMul: 1, moveSpd: 0, walk: 0, boomerangOut: false,
  atkActive: false, atkStep: 0, atkT: 0, atkHit: false, atkQueued: false, nextStep: 0, comboIdle: 0, swingId: 0,
  dashT: 0, dashCd: 0, dashDx: 0, dashDz: 0, dashId: 0, iframe: 0, hurtT: 0,
  devourT: -1, devourDur: 0, devourTarget: -1 as number, devourBoss: false,
  novaT: -1, novaWant: false, spearCd: 0, formT: 0, evolve: 0, dead: false, absorbing: 0, atkYaw: 0, inputLock: 0, novaCd: 0, devourCd: 0, stunT: 0, cdMul: 1,
  // 预输入：这一下按早了（硬直、冷却收尾、吞噬中），记下时刻，能放了马上放
  want: { dash: -9, attack: -9, spear: -9, devour: -9, weapon: -9, slot: -1 },
  // 画面朝向（见 turn.ts），不参与判定：face 上身，hip 腿，gait -1 = 倒着走
  face: Math.PI, faceV: 0, hip: Math.PI, hipV: 0, moveYaw: Math.PI, gait: 1, back: false, stepping: false, stepAmp: 0, lean: 0, castT: 0,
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
  hazards: Array.from({ length: 40 }, (): Hazard => ({ active: false, x: 0, z: 0, r: 1, t: 0, delay: 1, dmg: 0, color: 0, src: 0 })),
  lines: Array.from({ length: 16 }, (): TLine => ({ active: false, x: 0, z: 0, yaw: 0, len: 1, width: 1, t: 0, dur: 1 })),
  spears: Array.from({ length: 48 }, (): Spear => ({ active: false, kind: 0, x: 0, y: 0, z: 0, dx: 0, dz: 0, speed: 0, life: 0, dmg: 0, hits: [], bossHit: false, pierce: 99, back: false, t: 0 })),
  coins: Array.from({ length: 90 }, (): Coin => ({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, value: 1, spin: 0 })),
  runCoins: 0,
  bankPending: 0,
  mutT: 0,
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
/** 菜单界面（标题 / 选关 / 武器库 / 抽卡）：镜头环绕场景，不显示局内元素 */
/** 局外菜单（镜头环绕城市）。从暂停菜单打开的武器库/祭坛属于局内：画面停在战场上 */
export const inMenu = () => world.phase === 'title' || world.phase === 'levels'
  || ((world.phase === 'armory' || world.phase === 'gacha') && store.get().back !== 'paused')
let WAVE_TOTAL = 0
const P = () => world.player
// 难度 × 关卡 的合成倍率：开局时算一次，避免热循环里分配对象
let DD: DiffDef = DIFFS.normal
const D = () => DD
const L = () => LEVELS[world.level]
const WAVES_ = () => L().waves
const W = (): WeaponDef => WEAPONS[P().weapon]
const atkDef = (step: number): AttackDef => W().combo[step % W().combo.length]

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
  world.level = Math.max(0, Math.min(LAST_LEVEL, level))
  const base = DIFFS[world.diff], lv = L()
  DD = { ...base, hp: base.hp * lv.hp, dmg: base.dmg * lv.dmg, bullet: base.bullet * lv.bullet }
  store.set({ level: world.level, justUnlocked: -1, runCoins: 0, runTickets: 0 })
  setArena(world.level)
  buildNav()
  resetFx()
  world.player = mkPlayer()
  {
    const p = P(), meta = store.get().meta
    p.x = ARENA.start[0]; p.z = ARENA.start[1]
    p.loadout = meta.loadout.length ? [...meta.loadout] : ['claw']
    equipSlot(0, true)
  }
  for (const e of world.enemies) e.active = false
  for (const c of world.corpses) c.active = false
  for (const b of world.bullets) b.active = false
  for (const h of world.hazards) h.active = false
  for (const l of world.lines) l.active = false
  for (const s of world.spears) s.active = false
  for (const c of world.coins) c.active = false
  world.runCoins = 0; world.mutT = 6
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
  addPool(ARENA.start[0], ARENA.start[1] + 3, 30)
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
  b.hp = b.maxHp = Math.round(b.maxHp * D().hp * L().boss.hp)
  b.x = ARENA.bossAt[0]; b.z = ARENA.bossAt[1]; b.y = 40; b.state = 'intro'; b.t = 0
  const p = P()
  if (Math.hypot(p.x - b.x, p.z - b.z) < 10) b.z = p.z > b.z ? b.z - 14 : b.z + 14
  { const pos = { x: b.x, z: b.z }; pushOutObstacles(pos, b.radius); clampWalkable(pos, b.radius); b.x = pos.x; b.z = pos.z }
  audio.intensity = 2
  banner(L().boss.name, L().boss.sub, 'boss')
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
      randomPlazaPoint(rand, e)
      if (Math.hypot(e.x - p.x, e.z - p.z) > 12 && !pointInObstacle(e.x, e.z, 1)) break
    }
    e.y = 28; e.state = 'drop'
  } else {
    // 从大道尽头的出怪口跑进来：随机抽 3 个口，取离玩家最远的（带随机扰动，避免总是同一个）
    const gates = ARENA.gates
    let best = gates[0], bestD = -1
    for (let k = 0; k < 3; k++) {
      const g = pick(gates)
      const d = Math.hypot(g.x - p.x, g.z - p.z) + rand(0, 25)
      if (d > bestD) { bestD = d; best = g }
    }
    const depth = rand(1.5, 11)
    const lat = rand(-best.half + 1, best.half - 1)
    e.x = best.x + best.dx * depth + best.dz * lat
    e.z = best.z + best.dz * depth + best.dx * lat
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
interface HitOpts { knock: number; kx: number; kz: number; crit?: boolean; heavy?: boolean; noNum?: boolean; noStagger?: boolean; source?: 'melee' | 'spear' | 'nova' | 'orb' | 'boom' | 'dash' | 'thorn' | 'line' | 'bolt' | 'bleed' }

export function damageEnemy(e: Enemy, dmg: number, o: HitOpts) {
  if (!e.active || e.state === 'grabbed' || e.state === 'drop') return false
  const p = P()
  const weaponHit = o.source === 'melee' || o.source === 'line' || o.source === 'bolt'
  let d = dmg * (weaponHit && W().pierceArmor ? 1 : e.def.armor)
  if (e.state === 'stun') d *= 1.5
  e.hp -= d
  e.flash = 0.12
  world.stats.damage += d
  const ls = p.lifesteal + (weaponHit ? W().lifesteal : 0)
  if (ls > 0) p.hp = Math.min(p.maxHp, p.hp + d * ls * D().heal)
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
  if (o.noStagger) { /* 流血等持续伤害不打断 */ }
  else if (!e.def.elite && e.state !== 'stun') { e.state = 'stagger'; e.t = o.heavy ? 0.45 : 0.25 }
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
  // 金币：杂兵 70% 掉 1 枚，精英 5 枚
  if (e.def.elite) dropCoins(e.x, e.z, 5, 3)
  else if (Math.random() < 0.7) dropCoins(e.x, e.z, 1, Math.random() < 0.3 ? 2 : 1)
  // 波次最后一个敌人：慢动作
  if (!world.bossWave && world.killsLeft <= 0 && world.queue.length === 0) { slow(1.0, 0.2); shake(0.4) }
}

function hurtPlayer(dmg: number, sx: number, sz: number, knock = 6) {
  const p = P()
  if (p.iframe > 0 || p.devourT >= 0 || p.dead || world.phase !== 'playing') return false
  dmg = Math.round(dmg * D().dmg)
  p.hp -= dmg
  // 惩罚：失去血量，较重的攻击会打断出招并短暂硬直。大招不打断：血和冷却已经扣了，打断等于白放
  p.blood = Math.max(0, p.blood - dmg * 0.6)
  if (dmg >= 10) { p.atkActive = false; p.atkQueued = false; p.stunT = Math.min(0.4, 0.14 + dmg * 0.006) }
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
  const ls = p.lifesteal + W().lifesteal
  if (ls > 0) p.hp = Math.min(p.maxHp, p.hp + d * ls)
  dmgNum(b.x, 2.6 * b.scale * 0.6, b.z, d, crit ? 1 : 0)
  const dx = b.x - p.x, dz = b.z - p.z, dd = Math.hypot(dx, dz) || 1
  spray(b.x - (dx / dd) * b.radius, 1.6 * b.scale * 0.55, b.z - (dz / dd) * b.radius, dx / dd, 0.4, dz / dd, Math.min(22, 6 + Math.floor(d * 0.25)), 7, 0.6)
  if (b.state !== 'stun') {
    b.poise += d * (heavy ? 1.4 : 1)
    if (b.poise >= b.poiseMax) {
      b.poise = 0; b.state = 'stun'; b.t = 0
      clearBossAttacks()
      banner(TX.poiseBreak.title, TX.poiseBreak.sub, 'clear')
      slow(0.5, 0.25); shake(0.7); audio.explosion(true)
      addGlow(b.x, 3, b.z, 40, 12, 3, 2, 0.6, 0.35, 0.8, 10)
    }
  }
  if (b.phase === 1 && b.hp < b.maxHp * 0.5) {
    b.phase = 2; b.state = 'rage'; b.t = 0
    clearBossAttacks()
    banner(TX.enrage.title(L().boss.name.split(' · ')[0]), TX.enrage.sub, 'boss')
    audio.roar(0.8)
  }
  if (b.hp <= 1) {
    b.hp = 1; b.state = 'execute'; b.t = 0
    clearBossAttacks()
    for (const e of world.enemies) if (e.active && !e.def.elite) killEnemy(e, rand(-1, 1), rand(-1, 1), 10, false)
    slow(1.2, 0.2); shake(0.9)
    banner(TX.execute.title, TX.execute.sub, 'boss')
  }
  return true
}

function clearBossAttacks() {
  for (const h of world.hazards) h.active = false
  for (const l of world.lines) l.active = false
  world.boss.missileLeft = 0
}

function crit(extra = 0) { return Math.random() < 0.12 + extra }

// ═══════════════════════ 玩家 ═══════════════════════
/** 切换到出战槽位 i 的武器 */
function equipSlot(i: number, silent = false) {
  const p = P()
  const id = p.loadout[i]
  if (!id) return
  p.slot = i; p.weapon = id
  p.weaponMul = refineMul(store.get().meta.weapons[id] ?? 1)
  p.atkActive = false; p.nextStep = 0
  if (silent) return
  p.formT = 0.25
  burst(p.x + Math.sin(p.yaw) * 0.6, 1.2 * p.size, p.z + Math.cos(p.yaw) * 0.6, 24, 5)
  audio.squelch(false)
  flashPrompt(TX.weaponSwitch(WEAPONS[id].name, WEAPONS[id].style), 1)
}

/** 局内从武器库/祭坛返回：按新的出战配置换装，当前武器还在就保持手上这把 */
export function syncLoadout() {
  const p = P(), lo = store.get().meta.loadout
  const cur = p.weapon
  p.loadout = lo.length ? [...lo] : ['claw']
  const i = p.loadout.indexOf(cur)
  equipSlot(i >= 0 ? i : 0, i >= 0)
  store.set({ weapon: p.weapon, loadout: [...p.loadout] })
}

function startAttack(step: number) {
  const p = P()
  p.atkActive = true; p.atkStep = step; p.atkT = 0; p.atkHit = false; p.atkQueued = false
  p.want.attack = -9
  p.swingId++
  const def = atkDef(step)
  const wd = W()
  const aimYaw = Math.atan2(world.aimX - p.x, world.aimZ - p.z)
  p.atkYaw = aimYaw
  if (def.shots) {
    // 远程：轻度辅助瞄准，不突进
    const t = assistTarget(aimYaw, 28, 0.16)
    if (t) { p.atkYaw = Math.atan2(t.x - p.x, t.z - p.z); p.yaw = p.atkYaw }
    return
  }
  const R = def.range * rangeMul()
  // 吸附：鼠标方向 ±55° 内、1.9 倍攻击距离内的目标 → 转向并突进到贴脸（长兵器只转向）
  const t = assistTarget(aimYaw, wd.assist ? R * 1.9 + 1.5 : R + 1, wd.assist ? 0.95 : 0.45)
  if (t) {
    const ty = Math.atan2(t.x - p.x, t.z - p.z)
    p.atkYaw = ty; p.yaw = ty
    const gap = t.d - R * 0.55
    if (wd.assist && !def.blink && gap > 0) {
      const v = Math.min(gap * 9.5, 46)
      p.vx += Math.sin(ty) * v; p.vz += Math.cos(ty) * v
    }
  }
}

/** 命中附加效果：拉拽 / 流血 / 眩晕 */
function onWeaponHit(e: Enemy, def: AttackDef, kx: number, kz: number) {
  if (!e.active) return
  if (def.pull) {
    const k = e.def.elite ? 0.45 * (1 - e.def.knockRes * 0.5) : 1
    e.vx = -kx * def.pull * k; e.vz = -kz * def.pull * k
  }
  if (def.bleed) { e.bleed = Math.min(40, e.bleed + def.bleed); e.bleedT = 3 }
  if (def.stun && e.state !== 'drop' && e.state !== 'grabbed') {
    e.state = 'stun'; e.t = def.stun * (e.def.elite ? 0.75 : 1); e.attackAnim = 0; e.burstLeft = 0
  }
}

/** 前方地刺线：沿 yaw 方向长 len、半宽 w 的矩形内全部受击 */
function lineStrike(x: number, z: number, yaw: number, len: number, w: number, dmg: number) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw)
  const ex = x + fx * len, ez = z + fz * len
  for (let d = 1; d < len; d += 1.1) {
    const sx = x + fx * d + rand(-0.4, 0.4) * w, sz = z + fz * d + rand(-0.4, 0.4) * w
    if (!isWalkable(sx, sz)) break
    addSpike(sx, sz, rand(1.3, 2.4) * Math.sqrt(P().size), d * 0.022, 0.55)
  }
  for (const e of world.enemies) {
    if (!e.active) continue
    if (distToSegment(e.x, e.z, x, z, ex, ez) < w + e.def.radius) damageEnemy(e, dmg * rand(0.9, 1.1), { knock: 6, kx: fx, kz: fz, source: 'line' })
  }
  const b = world.boss
  if (b.active && distToSegment(b.x, b.z, x, z, ex, ez) < w + b.radius) damageBoss(dmg)
  audio.squelch(true)
}

/** 突进斩：沿朝向瞬移一段距离，路径上的敌人全部受击 */
function blinkStrike(def: AttackDef, dmg: number) {
  const p = P()
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw)
  const x0 = p.x, z0 = p.z
  const maxD = (def.blink ?? 40) * 0.14
  let d = 0
  const pos = { x: p.x, z: p.z }
  while (d < maxD) {
    pos.x = x0 + fx * (d + 0.5); pos.z = z0 + fz * (d + 0.5)
    if (!isWalkable(pos.x, pos.z, pRadius()) || pointInObstacle(pos.x, pos.z, pRadius())) break
    d += 0.5
  }
  const x1 = x0 + fx * d, z1 = z0 + fz * d
  for (let k = 0; k <= d; k += 0.8) addMist(x0 + fx * k, 1 * p.size, z0 + fz * k, 1, 0.4, 1.2 * p.size, 0.45)
  p.x = x1; p.z = z1
  p.iframe = Math.max(p.iframe, 0.25)
  p.vx += fx * 8; p.vz += fz * 8
  let hits = 0
  for (const e of world.enemies) {
    if (!e.active || e.swingHit === p.swingId) continue
    if (distToSegment(e.x, e.z, x0, z0, x1, z1) < 1.4 + e.def.radius) {
      e.swingHit = p.swingId
      const c = crit(W().crit)
      if (damageEnemy(e, dmg * (c ? 1.8 : 1), { knock: def.knock, kx: -fz, kz: fx, crit: c, heavy: true, source: 'melee' })) { hits++; onWeaponHit(e, def, -fz, fx) }
    }
  }
  const b = world.boss
  if (b.active && distToSegment(b.x, b.z, x0, z0, x1, z1) < 1.4 + b.radius) { b.swingHit = p.swingId; damageBoss(dmg, false, true) }
  addSlash((x0 + x1) / 2, 1.1 * p.size, (z0 + z1) / 2, p.yaw, 0.4, Math.max(2, d * 0.6), 0.22, 1, 0.3, ...FX.blink)
  audio.dash()
  if (hits) { stop(0.06); shake(0.25) }
}

function fireShots(def: AttackDef, dmg: number) {
  const p = P()
  const sh = def.shots!
  for (let k = 0; k < sh.n; k++) {
    const a = p.yaw + (sh.n === 1 ? rand(-0.025, 0.025) : (k / (sh.n - 1) - 0.5) * sh.spread + rand(-0.04, 0.04))
    const s = world.spears.find((x) => !x.active)
    if (!s) break
    Object.assign(s, {
      active: true, kind: 1, x: p.x + Math.sin(a) * 0.9 * p.size, y: 1.3 * p.size, z: p.z + Math.cos(a) * 0.9 * p.size,
      dx: Math.sin(a), dz: Math.cos(a), speed: sh.speed * rand(0.92, 1.05), life: sh.life, dmg, bossHit: false, pierce: sh.pierce, back: false, t: 0,
    })
    s.hits.length = 0
  }
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw)
  addGlow(p.x + fx * 1.2 * p.size, 1.3 * p.size, p.z + fz * 1.2 * p.size, sh.n > 1 ? 14 : 5, sh.n > 1 ? 7 : 4, ...FX.muzzle, 0.22, 0.18)
  spray(p.x + fx * p.size, 1.3 * p.size, p.z + fz * p.size, fx, 0.15, fz, sh.n > 1 ? 16 : 5, 9, 0.25)
  if (def.lunge < 0) { p.vx += fx * def.lunge; p.vz += fz * def.lunge }
  kick(-fx, -fz, sh.n > 1 ? 0.6 : 0.18)
  shake(sh.n > 1 ? 0.25 : 0.05)
  audio.gun(sh.n > 1 ? 0.5 : 0.3)
  if (sh.n > 1) audio.squelch(true)
}

function attackHit() {
  const p = P()
  const wd = W()
  const def = atkDef(p.atkStep)
  const mul = p.dmgMul * massDmg() * p.weaponMul
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw)
  if (def.shots) { fireShots(def, def.dmg * mul); return }
  if (def.blink) { blinkStrike(def, def.dmg * mul) }
  const R = def.range * rangeMul()
  const full = def.arc >= TAU - 0.01
  let hits = 0, kills = 0
  const base = def.dmg * mul
  if (!def.blink) {
    for (const e of world.enemies) {
      if (!e.active || e.swingHit === p.swingId) continue
      const dx = e.x - p.x, dz = e.z - p.z
      const d = Math.hypot(dx, dz)
      if (d > R + e.def.radius * e.def.scale * 0.8) continue
      if (!full && Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) > def.arc / 2 && d > e.def.radius + pRadius()) continue
      e.swingHit = p.swingId
      const c = crit(wd.crit)
      const kx = d > 0.01 ? dx / d : fx, kz = d > 0.01 ? dz / d : fz
      if (damageEnemy(e, base * rand(0.9, 1.1) * (c ? 1.8 : 1), { knock: def.knock, kx, kz, crit: c, heavy: def.heavy, source: 'melee' })) {
        hits++
        if (!e.active) kills++
        else onWeaponHit(e, def, kx, kz)
      }
    }
    const b = world.boss
    if (b.active && b.swingHit !== p.swingId) {
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz)
      if (d < R + b.radius && (full || Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) < def.arc / 2 + 0.4)) {
        b.swingHit = p.swingId
        const c = crit(wd.crit)
        if (damageBoss(base * rand(0.9, 1.1) * (c ? 1.8 : 1), c, def.heavy)) hits++
      }
    }
    // 挥砍可以斩断子弹
    if (wd.cutBullets) {
      for (const bl of world.bullets) {
        if (!bl.active) continue
        const dx = bl.x - p.x, dz = bl.z - p.z, d = Math.hypot(dx, dz)
        if (d < R + 0.5 && (full || Math.abs(angleDiff(p.yaw, Math.atan2(dx, dz))) < def.arc / 2)) {
          bl.active = false
          addGlow(bl.x, bl.y, bl.z, 6, 6, 3, 2, 0.5, 0.15, 0.3, 8)
        }
      }
    }
  }
  if (def.line) lineStrike(p.x, p.z, p.yaw, def.line.len * rangeMul(), def.line.w, def.dmg * def.line.mul * mul)
  if (def.boomerang && !p.boomerangOut) {
    const s = world.spears.find((x) => !x.active)
    if (s) {
      Object.assign(s, { active: true, kind: 2, x: p.x + fx, y: 1.2 * p.size, z: p.z + fz, dx: fx, dz: fz, speed: 27, life: 0.55, dmg: base, bossHit: false, pierce: 99, back: false, t: 0 })
      s.hits.length = 0
      p.boomerangOut = true
    }
  }
  // 视觉
  const sy = 1.05 * p.size
  const [cr, cg, cb] = wd.color
  if (full) {
    addSlash(p.x, sy * 0.6, p.z, p.yaw, TAU, R, 0.28, def.swing >= 0 ? 1 : -1, wd.slashW, cr, cg, cb)
    if (def.anim === 'slam') {
      addWave(p.x, p.z, R * 1.1, 0.35, ...FX.slamWave, 1)
      const n = wd.id === 'maul' ? 16 : 8
      for (let k = 0; k < n; k++) { const a = (k / n) * TAU + rand(-0.2, 0.2); addSpike(p.x + Math.cos(a) * R * 0.55, p.z + Math.sin(a) * R * 0.55, 1.2 * p.size * (wd.id === 'maul' ? 1.5 : 1), 0.02, 0.45) }
      burst(p.x, 0.2, p.z, 10, 6)
      if (wd.id === 'maul') { addMist(p.x, 0.4, p.z, 10, 4, 1.6); addGlow(p.x, 0.3, p.z, 24, 9, ...FX.slamSpark, 0.3, 0.5, 10) }
    }
  } else if (!def.blink) {
    const thrust = def.anim === 'thrust'
    addSlash(p.x, sy, p.z, p.yaw, thrust ? Math.max(0.25, def.arc) : def.arc, R, thrust ? 0.16 : wd.slashW > 0.45 ? 0.22 : 0.16, def.swing || 1, thrust ? 0.9 : wd.slashW, cr, cg, cb, (def.swing || 0) * 0.25)
  }
  const heavyHit = !!def.heavy || wd.id === 'maul'
  audio.slash(heavyHit, wd.bladeSfx)
  if (hits > 0) {
    audio.hit(heavyHit)
    stop((heavyHit ? 0.085 : 0.05) + Math.min(kills, 4) * 0.018 + (wd.id === 'maul' ? 0.03 : 0))
    shake(heavyHit ? 0.32 + (wd.id === 'maul' ? 0.2 : 0) : 0.1 + Math.min(hits, 5) * 0.025)
    kick(fx, fz, heavyHit ? 0.9 : 0.45 + Math.min(hits, 4) * 0.08)
    if (kills > 0) world.zoomPunch = Math.min(0.5, world.zoomPunch + 0.08 * kills)
  }
  // 小幅前冲（打空时也有前压感）
  if (def.lunge > 0) { p.vx += fx * def.lunge * 0.6; p.vz += fz * def.lunge * 0.6 }
}

/** 预输入保留多久（现实时间，秒） */
const BUFFER = 0.35
type Want = 'dash' | 'attack' | 'spear' | 'devour' | 'weapon'
const wants = (k: Want) => world.realTime - P().want[k] < BUFFER

function throwSpear() {
  const p = P()
  if (p.spearCd > 0) return
  if (p.blood < SPEAR_COST) { flashPrompt(TX.spearNoBlood); audio.ui(); p.spearCd = 0.25; return }
  p.blood -= SPEAR_COST
  p.spearCd = SPEAR_CD * p.cdMul
  const n = p.spearCount
  const aimYaw = Math.atan2(world.aimX - p.x, world.aimZ - p.z)
  const t = assistTarget(aimYaw, 24, 0.2)
  const baseYaw = t ? Math.atan2(t.x - p.x, t.z - p.z) : aimYaw
  p.yaw = baseYaw; p.castT = 0.2
  for (let k = 0; k < n; k++) {
    const off = n === 1 ? 0 : (k - (n - 1) / 2) * 0.2
    const a = baseYaw + off
    const s = world.spears.find((x) => !x.active)
    if (!s) break
    Object.assign(s, {
      active: true, kind: 0, x: p.x + Math.sin(a) * 0.8, y: 1.25 * p.size, z: p.z + Math.cos(a) * 0.8, dx: Math.sin(a), dz: Math.cos(a),
      speed: 42, life: 0.55 + 0.12 * p.size, dmg: 26 * p.dmgMul * p.spearMul * massDmg(), bossHit: false, pierce: 99, back: false, t: 0,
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
  addUlt(p.x, p.z, R, p.size)
  for (let r = 2; r < R; r += 1.5) {
    const n = Math.floor((r * TAU) / 1.7)
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + rand(-0.1, 0.1)
      addSpike(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, rand(1.6, 3.2) * (1 - r / R * 0.4) * Math.sqrt(p.size), r / 28, 0.75, true)
    }
  }
  addWave(p.x, p.z, R * 1.15, 0.5, ...FX.novaOuter, 1.4)
  addWave(p.x, p.z, R * 0.7, 0.35, ...FX.novaInner, 0.8)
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

/** raw：不受慢动作影响的时间，只给硬直用 */
function updatePlayer(dt: number, raw: number) {
  const p = P()
  if (p.dead) return
  p.iframe -= dt; p.hurtT -= dt; p.dashCd -= dt; p.spearCd -= dt; p.formT -= dt
  p.novaCd -= dt; p.devourCd -= dt; p.castT -= dt
  // 硬直按现实时间走：否则撞上击杀慢动作会被成倍拉长，像卡住一样
  p.stunT -= raw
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
    banner(TX.evolve(next.name), next.sub, 'evolve')
    audio.evolve()
    addWave(p.x, p.z, 10, 0.6, ...FX.evolve, 1.2)
    burst(p.x, 1.5 * p.size, p.z, 50, 9)
    slow(0.6, 0.3); shake(0.6)
    world.zoomPunch = 0.5
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3)
  }

  // 吞噬途中按的大招先记下，吞完立刻放
  if (hit('KeyQ')) p.novaWant = true
  const now = world.realTime
  if (hit('Space', 'ShiftLeft', 'ShiftRight')) p.want.dash = now
  if (input.lmbPressed && p.inputLock <= 0) p.want.attack = now
  if (input.rmbPressed) p.want.spear = now
  if (hit('KeyF', 'KeyE') && p.devourT < 0) p.want.devour = now
  // 滚轮拨一下会连发好几个事件，换武器的间隔里多出来的不记，免得多切一把
  if (hit('Tab', 'Digit1', 'Digit2', 'Digit3') || (hit('Wheel') && p.formT <= -FORM_CD + 0.25)) {
    p.want.weapon = now
    p.want.slot = hit('Digit1') ? 0 : hit('Digit2') ? 1 : hit('Digit3') ? 2 : -1
  }

  // ── 吞噬中 ──
  if (p.devourT >= 0) {
    p.moveSpd = 0; world.devourHint = -1
    updateDevour(dt)
    return
  }

  // ── 输入 ──
  let mx = 0, mz = 0
  if (down('KeyW', 'ArrowUp')) mz -= 1
  if (down('KeyS', 'ArrowDown')) mz += 1
  if (down('KeyA', 'ArrowLeft')) mx -= 1
  if (down('KeyD', 'ArrowRight')) mx += 1
  mx += input.moveX; mz += input.moveZ
  const ml = Math.hypot(mx, mz)
  if (ml > 0) { mx /= ml; mz /= ml }

  // 朝向鼠标
  const ax = world.aimX - p.x, az = world.aimZ - p.z
  const aimYaw = Math.atan2(ax, az)
  p.yaw = dampAngle(p.yaw, p.atkActive ? p.atkYaw : aimYaw, p.atkActive ? 40 : 20, dt)
  p.inputLock -= dt

  // 武器切换：1/2/3 直选，Tab / 滚轮轮换
  if (wants('weapon') && p.formT <= -FORM_CD + 0.25 && p.loadout.length > 1) {
    const want = p.want.slot >= 0 ? p.want.slot : (p.slot + 1) % p.loadout.length
    p.want.weapon = -9
    if (want !== p.slot && want < p.loadout.length) equipSlot(want)
  }

  // 冲刺
  if (wants('dash') && p.dashCd <= 0 && p.stunT <= 0) {
    p.want.dash = -9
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
  // 大招起手时先等它放完；冷却马上就好时也等一下，不急着提示
  if (wants('devour') && p.novaT < 0) {
    const left = BUFFER - (world.realTime - p.want.devour)
    if (world.devourHint === -2 || p.devourCd <= 0 || p.devourCd > left) { p.want.devour = -9; tryDevour() }
  }
  if (p.devourT >= 0) return

  // 血爆
  const wantNova = p.novaWant
  p.novaWant = false
  if (wantNova && p.novaT < 0) {
    if (p.novaCd > 0) { flashPrompt(TX.novaCd(p.novaCd.toFixed(1)), 0.8); audio.ui() }
    else if (p.blood >= NOVA_COST) { p.blood -= NOVA_COST; p.novaT = 0; p.novaCd = NOVA_CD * p.cdMul; p.atkActive = false; audio.squelch(true) }
    else { flashPrompt(TX.novaNoBlood(NOVA_COST)); audio.ui() }
  }
  if (p.novaT >= 0) {
    p.novaT += dt
    p.vx *= 0.8; p.vz *= 0.8
    if (Math.random() < 0.6) stream(p.x + rand(-3, 3), 0.1, p.z + rand(-3, 3), 1, 2)
    if (p.novaT >= 0.24) { doNova(); p.novaT = -1 }
  }

  // 血矛
  if ((wants('spear') || input.rmb) && p.novaT < 0 && p.stunT <= 0 && p.spearCd <= 0) { p.want.spear = -9; throwSpear() }

  // 武器攻击
  if (p.atkActive) {
    const def = atkDef(p.atkStep)
    p.atkT += dt * p.atkSpeed
    if (!p.atkHit && p.atkT >= def.hitAt) { p.atkHit = true; attackHit() }
    if (input.lmbPressed) p.atkQueued = true
    if (p.atkT >= def.dur) {
      p.atkActive = false
      p.nextStep = (p.atkStep + 1) % W().combo.length
      p.comboIdle = 0
      if (p.atkQueued || input.lmb) startAttack(p.nextStep)
    }
  } else {
    p.comboIdle += dt
    if (p.comboIdle > 0.55) p.nextStep = 0
    if ((wants('attack') || input.lmb) && p.novaT < 0 && p.dashT <= 0 && p.inputLock <= 0 && p.stunT <= 0) startAttack(p.nextStep)
  }

  // 移动
  const baseSpd = clamp(9.2 * (1 - (p.size - 1) * 0.1), 7, 10)
  let spd = baseSpd * (p.atkActive ? W().moveMul : 1) * (p.stunT > 0 ? 0.3 : 1) * (p.novaT >= 0 ? 0 : 1)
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
  if (p.moveSpd > 0.5) p.moveYaw = Math.atan2(vx, vz)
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
    p.atkActive = false; p.dashT = 0
    audio.devour(); audio.roar(0.9)
    slow(2.6, 0.45)
    store.set({ prompt: null })
    return
  }
  if (p.devourCd > 0) { flashPrompt(TX.devourCd(p.devourCd.toFixed(1)), 0.8); audio.ui(); return }
  const best = findDevour()
  if (!best) { flashPrompt(TX.devourNone, 1.4); return }
  best.state = 'grabbed'; best.t = 0
  p.devourT = 0; p.devourDur = best.def.elite ? 0.95 : 0.55; p.devourTarget = best.id; p.devourBoss = false
  p.devourCd = DEVOUR_CD * p.cdMul
  p.atkActive = false; p.dashT = 0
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
      addWave(b.x, b.z, 22, 0.9, ...FX.devourBossOuter, 2)
      addWave(b.x, b.z, 14, 0.6, ...FX.devourBossInner, 1)
      for (let i = 0; i < 30; i++) { const a = rand(0, TAU), r = rand(0, 12); addDecal(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, rand(1, 3.5)) }
      addPool(b.x, b.z, 80)
      audio.explosion(true); audio.squelch(true); audio.evolve()
      shake(1.2); slow(2, 0.3)
      world.zoomPunch = 1
      world.stats.devours++
      world.victoryT = 0
      // 通关奖励：金币 + 首通赠送抽卡次数
      dropCoins(b.x, b.z, 25, 4)
      let tickets = 0
      const meta = store.get().meta
      if (!meta.cleared.includes(world.level)) {
        tickets = FIRST_CLEAR_TICKETS[world.level] ?? 2
        const m = cloneMeta(meta); m.cleared.push(world.level); saveMeta(m); store.set({ meta: m })
      }
      bankCoins(tickets)
      store.set({ runTickets: tickets })
      // 通关：解锁下一关
      const un = store.get().unlocked
      if (world.level + 1 <= LAST_LEVEL && world.level + 1 > un) {
        saveUnlocked(world.level + 1)
        store.set({ unlocked: world.level + 1, justUnlocked: world.level + 1 })
      }
      banner(TX.victory.title, TX.victory.sub, 'evolve')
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
    addWave(p.x, p.z, 4 * p.size, 0.35, ...FX.devour, 0.8)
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

function addHazard(x: number, z: number, r: number, delay: number, dmg: number, color: 0 | 1 = 0, src: Hazard['src'] = 0) {
  const h = world.hazards.find((q) => !q.active)
  if (!h) return
  Object.assign(h, { active: true, x, z, r, t: 0, delay, dmg, color, src })
}
function addLine(x: number, z: number, yaw: number, len: number, width: number, dur: number) {
  const l = world.lines.find((q) => !q.active)
  if (!l) return
  Object.assign(l, { active: true, x, z, yaw, len, width, t: 0, dur })
}

const _f = { x: 0, z: 0 }
let bossClear = true, bossLosT = 0
const _st = { x: 0, z: 0 }
/** 追击方向：看得见玩家就直冲，被楼栋挡住就沿流场绕路；结果做平滑避免抖动 */
function steer(e: Enemy, nx: number, nz: number, dist: number, dt: number) {
  let tx = nx, tz = nz
  if (!e.clear && dist > 4 && flowDir(e.x, e.z, _f)) { tx = _f.x; tz = _f.z }
  const k = Math.min(1, dt * 9)
  e.sx += (tx - e.sx) * k; e.sz += (tz - e.sz) * k
  const l = Math.hypot(e.sx, e.sz) || 1
  _st.x = e.sx / l; _st.z = e.sz / l
  return _st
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
    // 视线（每 0.2s 刷新一次）
    e.losT -= dt
    if (e.losT <= 0) { e.losT = 0.2 + Math.random() * 0.05; e.los = losClear(e.x, e.z, p.x, p.z)
      // 有视线时再查低矮障碍：被车辆/集装箱挡住也走流场，免得顶着障碍卡住
      e.clear = e.los && pathClear(e.x, e.z, p.x, p.z, 0.4 * def.scale)
    }
    // 流血
    if (e.bleed > 0 && e.state !== 'drop' && e.state !== 'grabbed') {
      e.bleedT -= dt; e.bleedAcc += dt
      if (e.bleedAcc >= 0.5) {
        e.bleedAcc -= 0.5
        spray(e.x, 1.1 * def.scale, e.z, rand(-1, 1), 0.2, rand(-1, 1), 3, 2.5, 0.6)
        damageEnemy(e, e.bleed * 0.5 * p.dmgMul * p.weaponMul, { knock: 0, kx: 0, kz: 0, noStagger: true, source: 'bleed' })
        if (!e.active) continue
      }
      if (e.bleedT <= 0) e.bleed = 0
    }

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
        if (Math.random() < 0.7) addMist(e.x, 0.3, e.z, 1, 0.5, 0.9, 0.4, true)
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
          const sv = steer(e, nx, nz, dist, dt); mvx = sv.x; mvz = sv.z
          if (dist < 1.45 + pr && e.cd <= 0) { e.state = 'windup'; e.t = 0.38 }
          else if (dist > 3 + pr && dist < 6 + pr && e.cd <= 0 && Math.random() < dt * 0.9) {
            // 扑击：地面红线提示，0.45s 后高速前扑
            e.state = 'lungeWind'; e.t = 0.45; e.dx = nx; e.dz = nz; e.yaw = toYaw; e.cd = rand(2.2, 3.2)
            addLine(e.x, e.z, toYaw, 5.5, 0.45, 0.45)
          }
        } else if (e.type === 'bomber') {
          const sv = steer(e, nx, nz, dist, dt); mvx = sv.x; mvz = sv.z
          if (dist < 2.4 + pr) {
            e.state = 'fuse'; e.t = 0.8
            addHazard(e.x, e.z, 3.6, 0.8, 0, 1)
            audio.ui()
          }
        } else if (e.type === 'gunner') {
          if (dist > 14 || !e.los) { const sv = steer(e, nx, nz, dist, dt); mvx = sv.x; mvz = sv.z }
          else if (dist < 8) { mvx = -nx; mvz = -nz; spd *= 0.9 }
          else { mvx = -nz * e.strafe; mvz = nx * e.strafe; spd *= 0.55 }
          if (Math.random() < dt * 0.4) e.strafe *= -1
          if (e.cd <= 0 && dist < 22 && e.los) { e.state = 'windup'; e.t = 0.5; addLine(e.x, e.z, toYaw, Math.min(dist, 22), 0.12, 0.5) }
        } else if (e.type === 'brute') {
          const sv = steer(e, nx, nz, dist, dt); mvx = sv.x; mvz = sv.z
          if (dist < 3.4 + pr && e.cd <= 0) {
            e.state = 'windup'; e.t = 0.75
            addHazard(e.x, e.z, 4.0, 0.75, 0, 1)
          } else if (dist < 17 && dist > 5 && e.cd2 <= 0 && e.los) {
            e.state = 'chargeWind'; e.t = 0.9; e.cd2 = rand(5, 7)
            e.dx = nx; e.dz = nz; e.yaw = toYaw
            addLine(e.x, e.z, toYaw, 20, def.radius * def.scale * 1.1, 0.9)
          }
        } else if (e.type === 'hunter') {
          if (dist > 11 || !e.los) { const sv = steer(e, nx, nz, dist, dt); mvx = sv.x; mvz = sv.z }
          else if (dist < 6.5) { mvx = -nx; mvz = -nz }
          else { mvx = -nz * e.strafe; mvz = nx * e.strafe; spd *= 0.7 }
          if (Math.random() < dt * 0.6) e.strafe *= -1
          // 玩家攻击贴近时闪避
          if (p.atkActive && dist < 4 && e.cd2 > 1.5 && Math.random() < dt * 6) {
            e.state = 'dodge'; e.t = 0.22; e.dx = -nx * 0.6 - nz * e.strafe; e.dz = -nz * 0.6 + nx * e.strafe
            addMist(e.x, 1, e.z, 2, 1, 1, 0.4, true)
          } else if (e.cd2 <= 0 && dist < 20) {
            // 榴弹
            e.cd2 = rand(4, 5.5)
            addHazard(p.x + p.vx * 0.3, p.z + p.vz * 0.3, 3.2, 1.15, def.dmg * 2, 0, 1)
            e.attackAnim = 1
          } else if (e.cd <= 0 && dist < 18 && e.los) {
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
          addMist(e.x, 1, e.z, 6, 3, 1.6, 1.1, true)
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
      flashPrompt(TX.bruteWall, 1.3)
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
  const rage = b.phase === 2 ? L().boss.rage : 1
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
        addWave(b.x, b.z, 16, 0.7, ...FX.bossLandWave, 2)
        addGlow(b.x, 0.5, b.z, 80, 16, ...FX.bossLandSpark, 0.35, 1, 10)
        for (let i = 0; i < 12; i++) addDecal(b.x + rand(-5, 5), b.z + rand(-5, 5), 0.01)
        shake(1.2); audio.explosion(true); audio.roar(0.7)
        if (dist < 6) hurtPlayer(20, b.x, b.z, 20)
      }
      if (b.t > 2.8) { b.state = 'chase'; b.cd = 1.2 }
      break
    case 'chase': {
      b.yaw = dampAngle(b.yaw, toYaw, 3, dt)
      b.cd -= dt * rage
      bossLosT -= dt
      if (bossLosT <= 0) { bossLosT = 0.2; bossClear = pathClear(b.x, b.z, p.x, p.z, b.radius * 0.6) }
      if (dist > 5) {
        const sp = 3.6 * rage * (bossClear ? 1 : 1.25)
        let mx = dx / dist, mz = dz / dist
        if (!bossClear && flowDir(b.x, b.z, _f)) { mx = _f.x; mz = _f.z }
        b.x += mx * sp * dt; b.z += mz * sp * dt
        b.moveSpd = sp
      }
      if (b.cd <= 0) {
        const opts: string[] = []
        if (dist < 9) opts.push('slam', 'slam')
        // 被障碍挡住时光束/冲锋会穿模：只用越过障碍的导弹，或继续绕路
        if (bossClear) opts.push('beam')
        if (b.phase === 2 || dist > 10 || !bossClear) opts.push('missiles')
        if (b.phase === 2 && dist > 7 && bossClear) opts.push('charge', 'charge')
        if (!bossClear && Math.random() < 0.5) { b.cd = 0.8; break }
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
          b.missileLeft = b.phase === 2 ? Math.round(L().boss.missiles * 1.5) : L().boss.missiles; b.missileT = 0.5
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
        addWave(b.dx, b.dz, 6, 0.3, ...FX.bossSlamWave, 1.5)
        addGlow(b.dx, 0.3, b.dz, 50, 14, ...FX.bossSlamSpark, 0.3, 0.7, 12)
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
      if (Math.random() < 0.5) addGlow(b.x + Math.sin(b.yaw) * 2, 3.5, b.z + Math.cos(b.yaw) * 2, 1, 3, ...FX.bossBeamCharge, 0.3, 0.3)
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
      addGlow(b.x + Math.sin(b.beamYaw) * r, 0.3, b.z + Math.cos(b.beamYaw) * r, 2, 5, ...FX.bossBeamSpark, 0.25, 0.4, 8)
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
        addHazard(tx, tz, 2.9, 1.15, 17, 0, 2)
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
      if (Math.random() < 0.8) addMist(b.x, 0.5, b.z, 1, 1, 2, 0.5, true)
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
        flashPrompt(TX.bossWall)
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
        addWave(b.x, b.z, 12, 0.6, ...FX.bossSummon, 1)
        const list: EnemyType[] = b.summon40 ? ['thug', 'thug', 'bomber', 'bomber', 'gunner', 'gunner', 'hunter'] : ['thug', 'thug', 'thug', 'bomber', 'gunner', 'gunner']
        for (const t of list) {
          const e = spawnEnemy(t, false)
          if (e && t === 'hunter') { e.hp = e.maxHp = 140 }
        }
        flashPrompt(TX.bossSummon, 1.6)
      }
      if (b.t > 1.4) { b.state = 'chase'; b.cd = 0.8 }
      break
    case 'rage':
      b.attackAnim = 1
      if (Math.random() < 0.5) addGlow(b.x, 3, b.z, 2, 8, ...FX.bossRage, 0.3, 0.5)
      if (b.t > 1.6) { b.state = 'chase'; b.cd = 0.4 }
      break
    case 'recover':
      b.attackAnim = Math.max(0, b.attackAnim - dt)
      if (b.t > 0.7) b.state = 'chase'
      break
    case 'execute':
      if (Math.random() < 0.3) spray(b.x, 2.5, b.z, rand(-1, 1), 0.6, rand(-1, 1), 3, 3, 0.5)
      if (dist < 6 + b.radius) flashPrompt(TX.executePrompt, 0.25)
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
    if (b.life <= 0 || pointInObstacle(b.x, b.z) || !isWalkable(b.x, b.z)) {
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
    s.life -= dt; s.t += dt
    // 回旋血镰：飞出 → 折返追向玩家
    if (s.kind === 2 && s.back) {
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz) || 1
      s.dx = dx / d; s.dz = dz / d
      s.speed = Math.min(40, s.speed + dt * 40)
      if (d < 1.4 * p.size) { s.active = false; p.boomerangOut = false; continue }
    }
    const step = s.speed * dt
    s.x += s.dx * step; s.z += s.dz * step
    if (s.kind === 0) {
      if (Math.random() < 0.7) spray(s.x, s.y, s.z, -s.dx, 0, -s.dz, 1, 2, 0.3, 0.03, 0.06)
      addGlow(s.x, s.y, s.z, 1, 0.5, ...FX.spearTrail, 0.35, 0.18)
    } else if (s.kind === 1) {
      if (Math.random() < 0.5) addGlow(s.x, s.y, s.z, 1, 0.3, ...FX.boltTrail, 0.22, 0.14)
    } else if (Math.random() < 0.5) spray(s.x, s.y, s.z, rand(-1, 1), 0, rand(-1, 1), 1, 3, 0.4, 0.03, 0.07)
    const hitR = s.kind === 2 ? 1.5 : s.kind === 1 ? 0.45 : 0.7
    for (const e of world.enemies) {
      if (!e.active || s.hits.includes(e.id)) continue
      if (Math.hypot(e.x - s.x, e.z - s.z) < hitR + e.def.radius * e.def.scale) {
        s.hits.push(e.id)
        const c = crit(s.kind === 0 ? 0 : W().crit)
        damageEnemy(e, s.dmg * (c ? 1.8 : 1), { knock: s.kind === 1 ? 5 : 7, kx: s.dx, kz: s.dz, crit: c, source: s.kind === 0 ? 'spear' : 'bolt' })
        audio.hit(false)
        if (s.kind !== 1) stop(0.02)
        if (s.hits.length >= s.pierce) { s.life = 0; break }
      }
    }
    const b = world.boss
    if (b.active && !s.bossHit && Math.hypot(b.x - s.x, b.z - s.z) < b.radius + hitR) {
      s.bossHit = true
      damageBoss(s.dmg)
      audio.hit(false)
      if (s.kind === 1) s.life = 0
    }
    const pos = { x: s.x, z: s.z }
    const out = clampWalkable(pos, 0.1) || (s.kind !== 2 && pointInObstacle(s.x, s.z))
    if (s.kind === 2) {
      // 撞墙或飞到尽头就折返，折返后清空命中表（往返各打一次）
      if (!s.back && (s.life <= 0 || out)) { s.back = true; s.hits.length = 0; s.bossHit = false; s.speed = 18; if (out) { s.x = pos.x; s.z = pos.z } }
      if (s.back && s.t > 3) { s.active = false; p.boomerangOut = false }
      continue
    }
    if (s.life <= 0 || out) {
      s.active = false
      burst(s.x, s.y, s.z, s.kind === 1 ? 6 : 14, 6)
      if (s.kind === 0 && P().spearBoom) {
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
    addMist(bm.x, 0.8, bm.z, 5, 3, 1.4, 1.1, bm.fire)
    // fire = 敌人自爆，属于危险色，不随主题变
    if (bm.fire) addWave(bm.x, bm.z, bm.r * 1.2, 0.3, 3, 0.1, 0.1, 0.8)
    else addWave(bm.x, bm.z, bm.r * 1.2, 0.3, ...FX.burst, 0.8)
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
      addMist(h.x, 0.5, h.z, 2, 1.5, 1.6, 0.8, true)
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

// ═══════════════════════ 金币 ═══════════════════════
/** 在 (x,z) 抛出 n 枚金币，每枚面值 value（乘关卡与难度倍率） */
function dropCoins(x: number, z: number, n: number, value: number) {
  const v = Math.max(1, Math.round(value * L().coin * D().coin))
  for (let k = 0; k < n; k++) {
    const c = world.coins.find((q) => !q.active)
    if (!c) return
    const a = rand(0, TAU), sp = rand(1.5, 4.5)
    Object.assign(c, { active: true, x, y: 1, z, vx: Math.cos(a) * sp, vy: rand(6, 9), vz: Math.sin(a) * sp, t: 0, value: v, spin: rand(0, TAU) })
  }
}

function updateCoins(dt: number) {
  const p = P()
  // 清场 / 通关后全图金币自动飞向玩家
  const vacuum = world.betweenT >= 0 || world.victoryT >= 0
  for (const c of world.coins) {
    if (!c.active) continue
    c.t += dt
    c.spin += dt * 6
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz)
    const magnet = c.t > 0.55 && !p.dead && (vacuum || d < 7 + 2 * p.size)
    if (magnet) {
      const sp = 12 + c.t * 14
      c.vx = (dx / (d || 1)) * sp; c.vz = (dz / (d || 1)) * sp
      c.vy = (1.2 * p.size - c.y) * 8
    } else {
      c.vy -= 22 * dt
      const fr = Math.exp(-2.5 * dt)
      c.vx *= fr; c.vz *= fr
    }
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt
    if (c.y < 0.25 && !magnet) { c.y = 0.25; c.vy = Math.abs(c.vy) > 3 ? -c.vy * 0.35 : 0 }
    if (d < 1.1 * p.size && c.t > 0.3) {
      c.active = false
      world.runCoins += c.value
      world.bankPending += c.value
      addGlow(c.x, c.y, c.z, 3, 2.5, 3, 2.2, 0.6, 0.18, 0.3)
      audio.coin()
    }
    if (c.t > 25) c.active = false
  }
}

/** 把本局拾取的金币写入存档（10Hz 调用；立即入账，中途退出也不会丢） */
function bankCoins(tickets = 0) {
  if (world.bankPending <= 0 && tickets <= 0) return
  const m = cloneMeta(store.get().meta)
  m.coins += world.bankPending
  m.tickets += tickets
  world.bankPending = 0
  saveMeta(m)
  store.set({ meta: m })
}

// ═══════════════════════ 关卡机制 ═══════════════════════
function updateMutators(dt: number) {
  const mut = L().mutator
  if (mut === 'none' || world.phase !== 'playing' || P().dead || world.victoryT >= 0) return
  // 波次之间的选卡空档不触发
  if (world.betweenT >= 0 || world.waveIdx < 0) return
  world.mutT -= dt
  if (world.mutT > 0) return
  const p = P()
  if (mut === 'mortar') {
    // 迫击炮：两发预判落点 + 三发随机散布，红圈 1.6 秒后落弹，也会炸伤敌人
    world.mutT = rand(8, 11) * (world.bossWave ? 1.4 : 1)
    for (let k = 0; k < 5; k++) {
      const lead = k < 2
      const x = lead ? p.x + p.vx * 0.6 + rand(-2, 2) : p.x + rand(-13, 13)
      const z = lead ? p.z + p.vz * 0.6 + rand(-2, 2) : p.z + rand(-13, 13)
      if (isWalkable(x, z)) addHazard(x, z, 3.4, 1.6 + k * 0.12, 22, 0, 3)
    }
    flashPrompt(TX.mortar, 1.2)
    audio.gun(0.15)
  } else if (mut === 'pylons') {
    // 净化塔：轮流放出冲击环，冲刺的无敌帧可以穿过
    world.mutT = world.bossWave ? 3.2 : 2.4
    const i = Math.floor(world.time / 2.4) % PYLONS.length
    const [x, z] = PYLONS[i]
    const w = world.dwaves.find((q) => !q.active)
    if (w) Object.assign(w, { active: true, x, z, r: 2, speed: 9, maxR: 19, dmg: 12, hit: false })
    addGlow(x, 4, z, 24, 6, ...FX.shockRing, 0.35, 0.6)
    addWave(x, z, 4, 0.4, ...FX.shockRing, 1)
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
    banner(TX.waveClear, world.waveIdx + 1 < WAVES_().length ? TX.waveClearNext : TX.waveClearBoss, 'clear')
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
  const frozen = world.hitstop > 0
  if (frozen) { world.hitstop -= realDt; scale = 0.04 }
  else if (world.slowT > 0) { world.slowT -= realDt; scale = world.slowF }
  if (world.slowT <= 0) world.slowF = 1
  const dt = Math.min(realDt, 1 / 30) * scale
  world.time += dt
  if (world.phase === 'playing') world.stats.time += dt

  updateNav(dt, P().x, P().z)
  updatePlayer(dt, frozen ? dt : Math.min(realDt, 1 / 30))
  {
    const p = P()
    if (!p.dead) updateTurn(p, dt, p.atkActive ? (atkDef(p.atkStep).hitAt - p.atkT) / p.atkSpeed : -1)
  }
  updateEnemies(dt)
  updateBoss(dt)
  updateProjectiles(dt)
  updateCorpses(dt)
  updateCoins(dt)
  if (world.phase === 'playing') { updateSpawning(dt); updateMutators(dt) }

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
  bankCoins()
  const b = world.boss
  let prompt = world.prompt
  if (!prompt && p.devourT < 0 && !p.dead) {
    // 可吞噬提示
    const R = 2.4 + 1.1 * p.size
    for (const e of world.enemies) {
      if (!e.active || e.state === 'drop') continue
      const ok = !e.def.elite || e.hp / e.maxHp <= 0.35 || (e.state === 'stun' && e.hp / e.maxHp <= 0.5)
      if (e.def.elite && ok && Math.hypot(e.x - p.x, e.z - p.z) < R + e.def.radius) { prompt = TX.devourElite(e.def.name); break }
    }
  }
  store.set({
    hp: p.hp, maxHp: p.maxHp, blood: p.blood, mass: p.mass, weapon: p.weapon, loadout: p.loadout, runCoins: world.runCoins,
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
    boss: b.active ? { name: L().boss.name, hp: b.hp, maxHp: b.maxHp, poise: b.poise / b.poiseMax, phase: b.phase, stunned: b.state === 'stun' } : null,
    prompt,
    stats: { ...world.stats },
  })
}

export const devAPI = {
  coins(n = 1000) { const m = cloneMeta(store.get().meta); m.coins += n; saveMeta(m); store.set({ meta: m }) },
  level(i: number, play = false) { i = Math.min(i, LAST_LEVEL); store.set({ level: i, unlocked: Math.max(store.get().unlocked, i) }); if (play) newGame(i) },
  skipWave() {
    for (const e of world.enemies) if (e.active) killEnemy(e, 1, 0, 5, false)
    world.queue = []; world.killsLeft = 0
  },
  bossNow() { world.waveIdx = WAVES_().length - 1; world.queue = []; world.killsLeft = 0; for (const e of world.enemies) e.active = false },
}
