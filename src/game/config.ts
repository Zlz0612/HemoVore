import { ARENAS, type ArenaDef } from './arena'
import { THEME } from '../theme'

// 名称、描述、颜色、氛围都来自主题；这个文件只管数值。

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
const C = THEME.colors
export const ENEMIES: Record<EnemyType, EnemyDef> = {
  thug: {
    name: THEME.enemies.thug, hp: 34, speed: 4.6, radius: 0.45, scale: 1, dmg: 7, blood: 12, devourMass: 0.035,
    elite: false, armor: 1, knockRes: 0, body: C.enemyBody.thug, accent: C.enemyAccent.thug, torsoW: 1,
  },
  gunner: {
    name: THEME.enemies.gunner, hp: 13, speed: 4.0, radius: 0.45, scale: 1, dmg: 6, blood: 10, devourMass: 0.035,
    elite: false, armor: 1, knockRes: 0, body: C.enemyBody.gunner, accent: C.enemyAccent.gunner, torsoW: 1,
  },
  brute: {
    name: THEME.enemies.brute, hp: 320, speed: 3.2, radius: 0.95, scale: 1.75, dmg: 24, blood: 45, devourMass: 0.22,
    elite: true, armor: 0.65, knockRes: 0.85, body: C.enemyBody.brute, accent: C.enemyAccent.brute, torsoW: 1.35,
  },
  hunter: {
    name: THEME.enemies.hunter, hp: 190, speed: 6.6, radius: 0.55, scale: 1.15, dmg: 9, blood: 32, devourMass: 0.18,
    elite: true, armor: 0.85, knockRes: 0.6, body: C.enemyBody.hunter, accent: C.enemyAccent.hunter, torsoW: 0.92,
  },
  bomber: {
    name: THEME.enemies.bomber, hp: 18, speed: 7.0, radius: 0.45, scale: 0.95, dmg: 26, blood: 8, devourMass: 0.03,
    elite: false, armor: 1, knockRes: 0, body: C.enemyBody.bomber, accent: C.enemyAccent.bomber, torsoW: 1.08,
  },
}

// ───────────────────────── 波次 ─────────────────────────
export interface WaveDef { title: string; sub: string; spawns: Partial<Record<EnemyType, number>>; maxAlive: number; interval: number }
const T = THEME.levels
export const WAVES: WaveDef[] = [
  { ...T[0].waves[0], spawns: { thug: 24 }, maxAlive: 11, interval: 0.55 },
  { ...T[0].waves[1], spawns: { thug: 20, gunner: 12, bomber: 4 }, maxAlive: 15, interval: 0.5 },
  { ...T[0].waves[2], spawns: { thug: 20, gunner: 12, bomber: 6, brute: 2 }, maxAlive: 17, interval: 0.45 },
  { ...T[0].waves[3], spawns: { thug: 18, gunner: 14, bomber: 8, brute: 2, hunter: 3 }, maxAlive: 21, interval: 0.4 },
]

// ───────────────────────── 关卡 ─────────────────────────
// 每关 = 独立场地 + 若干夜 + 终夜首领。通关第 N 关解锁第 N+1 关（进度存 localStorage）
export interface Atmos { bg: string; fog: string; fogD: number; sky: string; ground: string; key: string; rim: string
  /** 风格化画面的灯光强度（写实画面用环境贴图，不读这里） */
  light: { sky: number; key: number; rim: number; ambient: number } }
export type Mutator = 'none' | 'mortar' | 'pylons'
export interface LevelDef {
  id: number; name: string; place: string; desc: string
  /** 关卡卡片上的规模 / 机制说明 */
  size: string; feature: string
  /** 当前主题没有开放这一关：不能进入，也不会被解锁 */
  closed: boolean
  waves: WaveDef[]
  hp: number; dmg: number; bullet: number
  boss: { name: string; sub: string; hp: number; rage: number; missiles: number }
  /** 金币掉落倍率 */
  coin: number
  mutator: Mutator
  arena: ArenaDef
  atmos: Atmos
}
const cardText = ({ name, place, desc, size, feature, closed = false }: (typeof T)[number]) => ({ name, place, desc, size, feature, closed })
export const LEVELS: LevelDef[] = [
  {
    id: 1, ...cardText(T[0]),
    waves: WAVES, hp: 1, dmg: 1, bullet: 1,
    boss: { ...T[0].boss, hp: 1, rage: 1.3, missiles: 9 },
    coin: 1, mutator: 'none', arena: ARENAS[0],
    atmos: THEME.atmos[0],
  },
  {
    id: 2, ...cardText(T[1]),
    waves: [
      { ...T[1].waves[0], spawns: { thug: 22, gunner: 14, bomber: 4 }, maxAlive: 16, interval: 0.46 },
      { ...T[1].waves[1], spawns: { thug: 20, gunner: 20, bomber: 8, brute: 1 }, maxAlive: 19, interval: 0.4 },
      { ...T[1].waves[2], spawns: { thug: 22, gunner: 16, bomber: 10, brute: 2, hunter: 1 }, maxAlive: 21, interval: 0.38 },
      { ...T[1].waves[3], spawns: { thug: 20, gunner: 18, bomber: 12, brute: 2, hunter: 4 }, maxAlive: 24, interval: 0.34 },
    ],
    hp: 1.3, dmg: 1.25, bullet: 1.12,
    boss: { ...T[1].boss, hp: 1.45, rage: 1.4, missiles: 12 },
    coin: 1.35, mutator: 'mortar', arena: ARENAS[1],
    atmos: THEME.atmos[1],
  },
  {
    id: 3, ...cardText(T[2]),
    waves: [
      { ...T[2].waves[0], spawns: { thug: 24, gunner: 16, bomber: 6, hunter: 1 }, maxAlive: 20, interval: 0.4 },
      { ...T[2].waves[1], spawns: { thug: 22, gunner: 18, bomber: 10, brute: 2, hunter: 2 }, maxAlive: 23, interval: 0.36 },
      { ...T[2].waves[2], spawns: { thug: 20, gunner: 20, bomber: 16, brute: 2, hunter: 3 }, maxAlive: 26, interval: 0.32 },
      { ...T[2].waves[3], spawns: { thug: 24, gunner: 20, bomber: 12, brute: 3, hunter: 4 }, maxAlive: 28, interval: 0.3 },
      { ...T[2].waves[4], spawns: { thug: 26, gunner: 22, bomber: 14, brute: 4, hunter: 5 }, maxAlive: 30, interval: 0.28 },
    ],
    hp: 1.6, dmg: 1.45, bullet: 1.25,
    boss: { ...T[2].boss, hp: 1.9, rage: 1.55, missiles: 15 },
    coin: 1.7, mutator: 'pylons', arena: ARENAS[2],
    atmos: THEME.atmos[2],
  },
]

/** 当前主题开放的最后一关（序号从 0 开始） */
export const LAST_LEVEL = LEVELS.filter((l) => !l.closed).length - 1

const PROG_KEY = THEME.storage + 'unlocked'
/** 已解锁的最高关卡序号（从 0 开始） */
export function loadUnlocked(): number {
  try { const n = Number(localStorage.getItem(PROG_KEY)); if (Number.isFinite(n) && n > 0) return Math.min(LAST_LEVEL, Math.floor(n)) } catch { /* 无存储 */ }
  return 0
}
export function saveUnlocked(n: number) {
  try { localStorage.setItem(PROG_KEY, String(n)) } catch { /* 无存储 */ }
}

// 技能冷却（秒）
export const SPEAR_CD = 0.9
export const NOVA_CD = 14
export const DEVOUR_CD = 4
export const DASH_CD = 1.1
export const FORM_CD = 0.35

// ───────────────────────── 难度 ─────────────────────────
export type Difficulty = 'normal' | 'hard' | 'nightmare'
export interface DiffDef { name: string; desc: string; dmg: number; hp: number; aggro: number; bullet: number; heal: number; extraElite: number; score: number; coin: number }
export const DIFFS: Record<Difficulty, DiffDef> = {
  normal: { ...THEME.diffs.normal, dmg: 1.35, hp: 1, aggro: 1, bullet: 1, heal: 1, extraElite: 0, score: 1, coin: 1 },
  hard: { ...THEME.diffs.hard, dmg: 2.1, hp: 1.3, aggro: 0.7, bullet: 1.15, heal: 0.5, extraElite: 1, score: 1.5, coin: 1.3 },
  nightmare: { ...THEME.diffs.nightmare, dmg: 2.8, hp: 1.6, aggro: 0.55, bullet: 1.3, heal: 0.32, extraElite: 2, score: 2.2, coin: 1.6 },
}

export const SPEAR_COST = 10
export const NOVA_COST = 50
export const MAX_BLOOD = 100
export const MAX_MASS = 3

// 进化阶段：体型阈值（主题里的第一个阶段是开局形态，没有阈值）
export const EVOLVE = [
  { ...THEME.stages[1], mass: 1.25 },
  { ...THEME.stages[2], mass: 1.6 },
  { ...THEME.stages[3], mass: 2.05 },
]

// ───────────────────────── 升级（血之馈赠） ─────────────────────────
export type Rarity = 'common' | 'rare' | 'epic'
export interface UpgradeDef { id: string; name: string; desc: string; rarity: Rarity; max: number; icon: string }
export const UPGRADES: UpgradeDef[] = [
  { id: 'claw', ...THEME.upgrades.claw, rarity: 'common', max: 4 },
  { id: 'frenzy', ...THEME.upgrades.frenzy, rarity: 'common', max: 3 },
  { id: 'heart', ...THEME.upgrades.heart, rarity: 'common', max: 3 },
  { id: 'siphon', ...THEME.upgrades.siphon, rarity: 'common', max: 2 },
  { id: 'lifesteal', ...THEME.upgrades.lifesteal, rarity: 'rare', max: 3 },
  { id: 'split', ...THEME.upgrades.split, rarity: 'rare', max: 2 },
  { id: 'spearboom', ...THEME.upgrades.spearboom, rarity: 'rare', max: 2 },
  { id: 'dash', ...THEME.upgrades.dash, rarity: 'rare', max: 2 },
  { id: 'haste', ...THEME.upgrades.haste, rarity: 'rare', max: 2 },
  { id: 'orbs', ...THEME.upgrades.orbs, rarity: 'epic', max: 2 },
  { id: 'corpse', ...THEME.upgrades.corpse, rarity: 'epic', max: 1 },
  { id: 'thorns', ...THEME.upgrades.thorns, rarity: 'rare', max: 2 },
  { id: 'glutton', ...THEME.upgrades.glutton, rarity: 'epic', max: 1 },
  { id: 'giant', ...THEME.upgrades.giant, rarity: 'epic', max: 2 },
]
export const RARITY_COLOR: Record<Rarity, string> = C.rarity
