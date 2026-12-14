import { clamp } from './math'

// ───────────────────────── 场地 ─────────────────────────
// 可行走区域 = 中央广场 ∪ 南北/东西两条大道（封锁线截断）
export const PLAZA = 40
export const AVENUE = 8
export const AVENUE_END = 56

const regions = [
  [-PLAZA, PLAZA, -PLAZA, PLAZA],
  [-AVENUE, AVENUE, -AVENUE_END, AVENUE_END],
  [-AVENUE_END, AVENUE_END, -AVENUE, AVENUE],
] as const

/** 把圆形实体约束在可行走区域内，返回是否被修正（用于冲锋撞墙判定） */
export function clampWalkable(p: { x: number; z: number }, r: number): boolean {
  let bestD = Infinity, bx = p.x, bz = p.z
  for (const [x0, x1, z0, z1] of regions) {
    const cx = clamp(p.x, x0 + r, x1 - r)
    const cz = clamp(p.z, z0 + r, z1 - r)
    const d = (cx - p.x) ** 2 + (cz - p.z) ** 2
    if (d === 0) return false
    if (d < bestD) { bestD = d; bx = cx; bz = cz }
  }
  p.x = bx; p.z = bz
  return true
}

/** 广场内的障碍物（车辆、水泥路障） AABB */
export interface Obstacle { x: number; z: number; hw: number; hd: number; rot: number; kind: 'car' | 'police' | 'barrier' | 'van' }
export const OBSTACLES: Obstacle[] = [
  { x: -22, z: -14, hw: 1.1, hd: 2.3, rot: 0, kind: 'police' },
  { x: -18.5, z: -16, hw: 1.1, hd: 2.3, rot: 0, kind: 'car' },
  { x: 24, z: 18, hw: 2.3, hd: 1.1, rot: Math.PI / 2, kind: 'police' },
  { x: 19, z: 25, hw: 1.3, hd: 2.8, rot: 0, kind: 'van' },
  { x: 14, z: -27, hw: 2.3, hd: 1.1, rot: Math.PI / 2, kind: 'car' },
  { x: -27, z: 22, hw: 1.1, hd: 2.3, rot: 0, kind: 'car' },
  { x: -10, z: 30, hw: 2.0, hd: 0.45, rot: 0, kind: 'barrier' },
  { x: 10, z: 8, hw: 0.45, hd: 2.0, rot: 0, kind: 'barrier' },
  { x: -30, z: -30, hw: 2.0, hd: 0.45, rot: 0, kind: 'barrier' },
  { x: 31, z: -12, hw: 0.45, hd: 2.0, rot: 0, kind: 'barrier' },
]

export function pushOutObstacles(p: { x: number; z: number }, r: number): boolean {
  let hit = false
  for (const o of OBSTACLES) {
    const cx = clamp(p.x, o.x - o.hw, o.x + o.hw)
    const cz = clamp(p.z, o.z - o.hd, o.z + o.hd)
    const dx = p.x - cx, dz = p.z - cz
    const d2 = dx * dx + dz * dz
    if (d2 < r * r) {
      hit = true
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2)
        p.x = cx + (dx / d) * r
        p.z = cz + (dz / d) * r
      } else {
        // 中心在盒内：沿最短轴推出
        const ox = o.hw + r - Math.abs(p.x - o.x)
        const oz = o.hd + r - Math.abs(p.z - o.z)
        if (ox < oz) p.x += Math.sign(p.x - o.x || 1) * ox
        else p.z += Math.sign(p.z - o.z || 1) * oz
      }
    }
  }
  return hit
}

export function pointInObstacle(x: number, z: number) {
  for (const o of OBSTACLES) if (Math.abs(x - o.x) < o.hw && Math.abs(z - o.z) < o.hd) return true
  return false
}

// ───────────────────────── 敌人 ─────────────────────────
export type EnemyType = 'thug' | 'gunner' | 'brute' | 'hunter' | 'bomber'
export interface EnemyDef {
  name: string
  hp: number
  speed: number
  radius: number
  scale: number
  dmg: number
  blood: number      // 死亡留下的血泊量
  devourMass: number // 吞噬获得的体型
  elite: boolean
  armor: number      // 受到伤害倍率
  knockRes: number   // 击退抗性 0~1
  body: [number, number, number]
  accent: [number, number, number] // 面罩发光色（线性空间，>1 会触发辉光）
  torsoW: number
}
export const ENEMIES: Record<EnemyType, EnemyDef> = {
  thug: {
    name: '治安队员', hp: 34, speed: 4.6, radius: 0.45, scale: 1, dmg: 7, blood: 12, devourMass: 0.035,
    elite: false, armor: 1, knockRes: 0, body: [0.16, 0.24, 0.46], accent: [0.3, 1.8, 3.0], torsoW: 1,
  },
  gunner: {
    name: '封锁枪手', hp: 13, speed: 4.0, radius: 0.45, scale: 1, dmg: 6, blood: 10, devourMass: 0.035,
    elite: false, armor: 1, knockRes: 0, body: [0.3, 0.32, 0.16], accent: [3.0, 2.2, 0.3], torsoW: 1,
  },
  brute: {
    name: '重装处刑者', hp: 320, speed: 3.2, radius: 0.95, scale: 1.75, dmg: 24, blood: 45, devourMass: 0.22,
    elite: true, armor: 0.65, knockRes: 0.85, body: [0.34, 0.34, 0.38], accent: [3.2, 0.9, 0.1], torsoW: 1.35,
  },
  hunter: {
    name: '猎杀者', hp: 190, speed: 6.6, radius: 0.55, scale: 1.15, dmg: 9, blood: 32, devourMass: 0.18,
    elite: true, armor: 0.85, knockRes: 0.6, body: [0.2, 0.12, 0.26], accent: [3.0, 0.15, 2.2], torsoW: 0.92,
  },
  bomber: {
    name: '自爆兵', hp: 18, speed: 7.0, radius: 0.45, scale: 0.95, dmg: 26, blood: 8, devourMass: 0.03,
    elite: false, armor: 1, knockRes: 0, body: [0.55, 0.28, 0.06], accent: [4.0, 1.4, 0.1], torsoW: 1.08,
  },
}

// ───────────────────────── 波次 ─────────────────────────
export interface WaveDef { title: string; sub: string; spawns: Partial<Record<EnemyType, number>>; maxAlive: number; interval: number }
export const WAVES: WaveDef[] = [
  { title: '第一夜 · 狩猎开始', sub: '撕碎他们，吸干街道上的血', spawns: { thug: 24 }, maxAlive: 11, interval: 0.55 },
  { title: '第二夜 · 封锁线', sub: '枪手保持距离；「自爆兵」靠近会引爆——提前击杀可引发连锁爆炸', spawns: { thug: 20, gunner: 12, bomber: 4 }, maxAlive: 15, interval: 0.5 },
  { title: '第三夜 · 重装部队', sub: '精英「重装处刑者」：正面装甲，冲锋撞墙会眩晕', spawns: { thug: 20, gunner: 12, bomber: 6, brute: 2 }, maxAlive: 17, interval: 0.45 },
  { title: '第四夜 · 猎杀小队', sub: '精英「猎杀者」：高速、投掷榴弹，注意地面红圈', spawns: { thug: 18, gunner: 14, bomber: 8, brute: 2, hunter: 3 }, maxAlive: 21, interval: 0.4 },
]

// ───────────────────────── 关卡 ─────────────────────────
// 每关 = 若干夜 + 终夜首领。通关第 N 关解锁第 N+1 关（进度存 localStorage）
export interface Atmos { bg: string; fog: string; fogD: number; sky: string; ground: string; key: string; rim: string }
export interface LevelDef {
  id: number; name: string; place: string; desc: string
  waves: WaveDef[]
  hp: number; dmg: number; bullet: number; bossHp: number
  atmos: Atmos
}
export const LEVELS: LevelDef[] = [
  {
    id: 1, name: '血夜初醒', place: '中央广场', desc: '在封锁的广场上醒来，撕开第一道防线。',
    waves: WAVES, hp: 1, dmg: 1, bullet: 1, bossHp: 1,
    atmos: { bg: '#07040b', fog: '#1a1424', fogD: 0.0085, sky: '#8a9ad0', ground: '#3a2028', key: '#c0ccff', rim: '#ff7a5a' },
  },
  {
    id: 2, name: '封锁区', place: '军管街区', desc: '火力网更密，精英更早登场，自爆兵成群。',
    waves: [
      { title: '第一夜 · 宵禁', sub: '枪手从一开始就在等你', spawns: { thug: 20, gunner: 12, bomber: 4 }, maxAlive: 15, interval: 0.48 },
      { title: '第二夜 · 交叉火力', sub: '别站在枪线的交点上', spawns: { thug: 18, gunner: 18, bomber: 6, brute: 1 }, maxAlive: 18, interval: 0.42 },
      { title: '第三夜 · 铁幕', sub: '两名「重装处刑者」并肩推进', spawns: { thug: 20, gunner: 14, bomber: 8, brute: 2, hunter: 1 }, maxAlive: 20, interval: 0.4 },
      { title: '第四夜 · 围猎', sub: '猎杀小队全员出动', spawns: { thug: 18, gunner: 16, bomber: 10, brute: 2, hunter: 4 }, maxAlive: 23, interval: 0.36 },
    ],
    hp: 1.2, dmg: 1.15, bullet: 1.1, bossHp: 1.35,
    atmos: { bg: '#050709', fog: '#141c22', fogD: 0.0095, sky: '#7aa8c0', ground: '#2a2420', key: '#b8e0ff', rim: '#ffb040' },
  },
  {
    id: 3, name: '猩红黎明', place: '净化中枢', desc: '最后的夜晚。天亮之前，吞下整座城市。',
    waves: [
      { title: '第一夜 · 血月', sub: '它们知道你要来', spawns: { thug: 22, gunner: 14, bomber: 6, hunter: 1 }, maxAlive: 18, interval: 0.42 },
      { title: '第二夜 · 绞肉机', sub: '重装与猎杀者混编', spawns: { thug: 20, gunner: 16, bomber: 8, brute: 2, hunter: 2 }, maxAlive: 21, interval: 0.38 },
      { title: '第三夜 · 焦土', sub: '榴弹与自爆兵会把地面炸成火海', spawns: { thug: 18, gunner: 18, bomber: 14, brute: 2, hunter: 3 }, maxAlive: 24, interval: 0.34 },
      { title: '第四夜 · 最后防线', sub: '活下来，就是黎明', spawns: { thug: 22, gunner: 18, bomber: 10, brute: 3, hunter: 4 }, maxAlive: 26, interval: 0.32 },
    ],
    hp: 1.4, dmg: 1.3, bullet: 1.2, bossHp: 1.75,
    atmos: { bg: '#0b0305', fog: '#2a0c10', fogD: 0.009, sky: '#c08a90', ground: '#401418', key: '#ffd0c0', rim: '#ff3040' },
  },
]

const PROG_KEY = 'hemo-unlocked'
/** 已解锁的最高关卡序号（从 0 开始） */
export function loadUnlocked(): number {
  try { const n = Number(localStorage.getItem(PROG_KEY)); if (Number.isFinite(n) && n > 0) return Math.min(LEVELS.length - 1, Math.floor(n)) } catch { /* 无存储 */ }
  return 0
}
export function saveUnlocked(n: number) {
  try { localStorage.setItem(PROG_KEY, String(n)) } catch { /* 无存储 */ }
}

// ───────────────────────── 玩家攻击 ─────────────────────────
export interface AttackDef { dur: number; hitAt: number; dmg: number; range: number; arc: number; knock: number; lunge: number; swing: number; heavy?: boolean }
export const ATTACKS: Record<'claw' | 'blade', AttackDef[]> = {
  claw: [
    { dur: 0.3, hitAt: 0.09, dmg: 15, range: 2.7, arc: 2.5, knock: 6, lunge: 5, swing: 1 },
    { dur: 0.3, hitAt: 0.09, dmg: 15, range: 2.7, arc: 2.5, knock: 6, lunge: 5, swing: -1 },
    { dur: 0.48, hitAt: 0.2, dmg: 34, range: 3.6, arc: Math.PI * 2, knock: 15, lunge: 2, swing: 0, heavy: true },
  ],
  blade: [
    { dur: 0.42, hitAt: 0.15, dmg: 28, range: 4.6, arc: 3.3, knock: 9, lunge: 6, swing: 1 },
    { dur: 0.42, hitAt: 0.15, dmg: 28, range: 4.6, arc: 3.3, knock: 9, lunge: 6, swing: -1 },
    { dur: 0.62, hitAt: 0.26, dmg: 60, range: 5.6, arc: Math.PI * 2, knock: 18, lunge: 3, swing: 2, heavy: true },
  ],
}

// 技能冷却（秒）
export const SPEAR_CD = 0.9
export const NOVA_CD = 14
export const DEVOUR_CD = 4
export const DASH_CD = 1.1
export const FORM_CD = 0.6

// ───────────────────────── 难度 ─────────────────────────
export type Difficulty = 'normal' | 'hard' | 'nightmare'
export interface DiffDef { name: string; desc: string; dmg: number; hp: number; aggro: number; bullet: number; heal: number; extraElite: number; score: number }
export const DIFFS: Record<Difficulty, DiffDef> = {
  normal: { name: '普通', desc: '体验爽快割草', dmg: 1.35, hp: 1, aggro: 1, bullet: 1, heal: 1, extraElite: 0, score: 1 },
  hard: { name: '困难', desc: '伤害更高、回复减少，需要走位', dmg: 2.1, hp: 1.3, aggro: 0.7, bullet: 1.15, heal: 0.5, extraElite: 1, score: 1.5 },
  nightmare: { name: '噩梦', desc: '一步走错就会被净化', dmg: 2.8, hp: 1.6, aggro: 0.55, bullet: 1.3, heal: 0.32, extraElite: 2, score: 2.2 },
}

export const SPEAR_COST = 10
export const NOVA_COST = 50
export const MAX_BLOOD = 100
export const MAX_MASS = 3

// 进化阶段：体型阈值
export const EVOLVE = [
  { mass: 1.25, name: '二阶 · 血裔', sub: '背生血触' },
  { mass: 1.6, name: '三阶 · 噬血魔', sub: '骨刺突出，攻击范围扩大' },
  { mass: 2.05, name: '四阶 · 血肉巨像', sub: '你已成为城市的噩梦' },
]

// ───────────────────────── 升级（血之馈赠） ─────────────────────────
export type Rarity = 'common' | 'rare' | 'epic'
export interface UpgradeDef { id: string; name: string; desc: string; rarity: Rarity; max: number; icon: string }
export const UPGRADES: UpgradeDef[] = [
  { id: 'claw', name: '獠牙淬血', desc: '近战伤害 +25%', rarity: 'common', max: 4, icon: '爪' },
  { id: 'frenzy', name: '狂乱', desc: '攻击速度 +18%', rarity: 'common', max: 3, icon: '狂' },
  { id: 'heart', name: '第二心脏', desc: '最大生命 +40，并完全治愈', rarity: 'common', max: 3, icon: '心' },
  { id: 'siphon', name: '虹吸', desc: '吸干血液时获得的血量与回复 +40%', rarity: 'common', max: 2, icon: '吸' },
  { id: 'lifesteal', name: '血之渴求', desc: '造成伤害的 5% 转化为生命', rarity: 'rare', max: 3, icon: '渴' },
  { id: 'split', name: '分裂血矛', desc: '血矛额外投出 2 根（扇形）', rarity: 'rare', max: 2, icon: '矛' },
  { id: 'spearboom', name: '血矛爆裂', desc: '血矛飞行终点爆炸，伤害 +40%', rarity: 'rare', max: 2, icon: '爆' },
  { id: 'dash', name: '血影', desc: '冲刺冷却 -35%，冲刺穿过敌人造成伤害', rarity: 'rare', max: 2, icon: '影' },
  { id: 'haste', name: '血脉沸腾', desc: '血矛、血爆、吞噬冷却 -25%', rarity: 'rare', max: 2, icon: '沸' },
  { id: 'orbs', name: '血环', desc: '3 颗血珠环绕身体，持续绞杀', rarity: 'epic', max: 2, icon: '环' },
  { id: 'corpse', name: '尸爆', desc: '敌人死亡时血液爆裂，波及周围（可连锁）', rarity: 'epic', max: 1, icon: '尸' },
  { id: 'thorns', name: '血棘', desc: '受击时地面刺出血棘反击', rarity: 'rare', max: 2, icon: '棘' },
  { id: 'glutton', name: '暴食', desc: '吞噬回复 +60%，体型成长 +50%', rarity: 'epic', max: 1, icon: '噬' },
  { id: 'giant', name: '巨化', desc: '体型立即 +0.35，最大生命 +25', rarity: 'epic', max: 2, icon: '巨' },
]
export const RARITY_COLOR: Record<Rarity, string> = { common: '#c9b9b9', rare: '#ff4d5e', epic: '#ffb347' }
