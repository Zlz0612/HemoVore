// 极简外部状态仓库：游戏循环低频推送快照给 React UI，避免每帧触发 React 渲染
import { LAST_LEVEL, loadUnlocked, type Difficulty, type UpgradeDef } from './config'
import { loadMeta, type DrawResult, type Meta } from './meta'
import type { WeaponId } from './weapons'
import { THEME, TITLE_STYLE } from '../theme'

export type Phase = 'title' | 'levels' | 'armory' | 'gacha' | 'playing' | 'upgrade' | 'paused' | 'dead' | 'victory'

export interface UIState {
  phase: Phase
  hp: number; maxHp: number
  blood: number
  mass: number
  /** 当前武器与本局出战槽位 */
  weapon: WeaponId
  loadout: WeaponId[]
  /** 本局拾取的金币 */
  runCoins: number
  /** 局外存档（金币 / 抽卡次数 / 武器库） */
  meta: Meta
  /** 最近一次抽卡结果（null = 未在展示） */
  gacha: DrawResult[] | null
  /** 本局通关奖励：首通赠送的抽卡次数 */
  runTickets: number
  /** 从哪个界面进入武器库 / 抽卡，返回时回到那里 */
  back: Phase
  wave: number; waveTotal: number
  killsLeft: number
  kills: number
  combo: number; comboT: number
  dashReady: number
  cds: Record<'spear' | 'nova' | 'devour' | 'dash', [number, number]>
  stunned: boolean
  difficulty: Difficulty
  level: number      // 当前 / 选中的关卡序号
  unlocked: number   // 已解锁的最高关卡序号
  justUnlocked: number // 本局通关新解锁的关卡（-1 = 无）
  boss: null | { name: string; hp: number; maxHp: number; poise: number; phase: number; stunned: boolean }
  banner: null | { id: number; title: string; sub: string; kind: 'wave' | 'evolve' | 'boss' | 'clear' }
  prompt: string | null
  choices: UpgradeDef[]
  owned: Record<string, number>
  stats: { time: number; kills: number; devours: number; maxCombo: number; maxMass: number; damage: number }
  hurtPulse: number
  muted: boolean
  quality: 'high' | 'low'
  /** 画面风格：real = 写实版；demo = 第一版风格化画面（Demo 模式） */
  style: 'real' | 'demo'
  showHelp: boolean
}

const DIFF_KEY = THEME.storage + 'diff'
function savedDiff(): Difficulty {
  try { const d = localStorage.getItem(DIFF_KEY); if (d === 'normal' || d === 'hard' || d === 'nightmare') return d } catch { /* 无存储 */ }
  return 'normal'
}
export function saveDiff(d: Difficulty) {
  try { localStorage.setItem(DIFF_KEY, d) } catch { /* 无存储 */ }
}

const savedMeta = loadMeta()
/** 通关过第 N 关就该解锁第 N+1 关：后面的关卡是后来才开放的，老存档只记了通关，没记解锁 */
const unlocked = Math.min(LAST_LEVEL, Math.max(loadUnlocked(), ...savedMeta.cleared.map((i) => i + 1)))

let state: UIState = {
  phase: 'title', hp: 100, maxHp: 100, blood: 0, mass: 1, weapon: 'claw', loadout: ['claw', 'blade'], runCoins: 0, meta: savedMeta, gacha: null, runTickets: 0, back: 'levels', wave: 0, waveTotal: 5,
  killsLeft: 0, kills: 0, combo: 0, comboT: 0, dashReady: 1,
  cds: { spear: [0, 1], nova: [0, 1], devour: [0, 1], dash: [0, 1] }, stunned: false, difficulty: savedDiff(), level: 0, unlocked, justUnlocked: -1, boss: null, banner: null, prompt: null,
  choices: [], owned: {}, stats: { time: 0, kills: 0, devours: 0, maxCombo: 0, maxMass: 1, damage: 0 },
  hurtPulse: 0, muted: false, quality: 'high', style: TITLE_STYLE, showHelp: true,
}
const subs = new Set<() => void>()

export const store = {
  get: () => state,
  set(patch: Partial<UIState>) {
    state = { ...state, ...patch }
    subs.forEach((f) => f())
  },
  subscribe(f: () => void) {
    subs.add(f)
    return () => { subs.delete(f) }
  },
}
