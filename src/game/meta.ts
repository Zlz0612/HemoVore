// 局外成长：金币、抽卡次数、武器库、出战配置。纯数据 + localStorage，不依赖 store。
import { MAX_REFINE, WEAPONS, WEAPON_LIST, type WeaponId, type WeaponRarity } from './weapons'
import { THEME } from '../theme'

export interface Meta {
  coins: number
  tickets: number
  /** 已拥有的武器 → 精炼等级（1 起） */
  weapons: Partial<Record<WeaponId, number>>
  /** 出战武器（最多 3 把，按槽位顺序） */
  loadout: WeaponId[]
  /** 距上次史诗及以上的抽数（保底计数） */
  pity: number
  draws: number
  /** 已首通的关卡序号 */
  cleared: number[]
}

/** 试玩用：金币无限，兑换不扣钱。存档里的真实余额照常累计，改回 false 就恢复 */
export const INFINITE_COINS: boolean = true
export const TICKET_COST = 120
export const TICKET_10_COST = 1080
export const PITY = 10
export const MAX_SLOTS = 3
export const DUP_REFUND = 60
/** 首通奖励抽卡次数（按关卡序号） */
export const FIRST_CLEAR_TICKETS = [2, 3, 4]
export const GACHA_RATES: Record<Exclude<WeaponRarity, 'base'>, number> = { legend: 0.06, epic: 0.24, rare: 0.7 }

const KEY = THEME.storage + 'meta'
const fresh = (): Meta => ({ coins: 0, tickets: 1, weapons: { claw: 1, blade: 1 }, loadout: ['claw', 'blade'], pity: 0, draws: 0, cleared: [] })

export function loadMeta(): Meta {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const m = { ...fresh(), ...JSON.parse(raw) } as Meta
      m.weapons = { claw: 1, blade: 1, ...m.weapons }
      m.loadout = (m.loadout ?? []).filter((id) => WEAPONS[id] && m.weapons[id]).slice(0, MAX_SLOTS)
      if (!m.loadout.length) m.loadout = ['claw', 'blade']
      m.coins = Math.max(0, Math.floor(m.coins || 0))
      m.tickets = Math.max(0, Math.floor(m.tickets || 0))
      return m
    }
  } catch { /* 无存储或数据损坏：重新开始 */ }
  return fresh()
}

export function saveMeta(m: Meta) {
  try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* 无存储 */ }
}

export const cloneMeta = (m: Meta): Meta => ({ ...m, weapons: { ...m.weapons }, loadout: [...m.loadout], cleared: [...m.cleared] })

export const canAfford = (m: Meta, cost: number) => INFINITE_COINS || m.coins >= cost
/** 界面上显示的余额 */
export const coinText = (m: Meta) => (INFINITE_COINS ? '∞' : String(m.coins))

/** 用金币兑换抽卡次数；返回是否成功 */
export function buyTickets(m: Meta, n: 1 | 10) {
  const cost = n === 10 ? TICKET_10_COST : TICKET_COST
  if (!canAfford(m, cost)) return false
  if (!INFINITE_COINS) m.coins -= cost
  m.tickets += n
  return true
}

export interface DrawResult { id: WeaponId; isNew: boolean; level: number; refund: number }

/** 抽一次（调用方保证 tickets > 0） */
export function drawOnce(m: Meta): DrawResult {
  m.tickets--; m.draws++; m.pity++
  const r = Math.random()
  let tier: Exclude<WeaponRarity, 'base'>
  if (m.pity >= PITY) tier = r < 0.25 ? 'legend' : 'epic'
  else tier = r < GACHA_RATES.legend ? 'legend' : r < GACHA_RATES.legend + GACHA_RATES.epic ? 'epic' : 'rare'
  if (tier !== 'rare') m.pity = 0
  // 同稀有度内：未拥有的武器权重 ×3，让新武器来得更快
  const pool = WEAPON_LIST.filter((w) => w.rarity === tier)
  let total = 0
  for (const w of pool) total += m.weapons[w.id] ? 1 : 3
  let k = Math.random() * total
  let id = pool[pool.length - 1].id
  for (const w of pool) { k -= m.weapons[w.id] ? 1 : 3; if (k <= 0) { id = w.id; break } }

  const lv = m.weapons[id] ?? 0
  if (lv === 0) {
    m.weapons[id] = 1
    if (m.loadout.length < MAX_SLOTS) m.loadout.push(id)
    return { id, isNew: true, level: 1, refund: 0 }
  }
  if (lv < MAX_REFINE) {
    m.weapons[id] = lv + 1
    return { id, isNew: false, level: lv + 1, refund: 0 }
  }
  m.coins += DUP_REFUND
  return { id, isNew: false, level: lv, refund: DUP_REFUND }
}

/** 把武器放进第 slot 个槽位；若它已在别的槽位则交换 */
export function equip(m: Meta, slot: number, id: WeaponId) {
  if (!m.weapons[id]) return
  const cur = m.loadout.indexOf(id)
  if (slot >= m.loadout.length) {
    if (cur >= 0) return
    m.loadout.push(id)
    return
  }
  if (cur >= 0) m.loadout[cur] = m.loadout[slot]
  m.loadout[slot] = id
}

export function unequip(m: Meta, slot: number) {
  if (m.loadout.length <= 1) return
  m.loadout.splice(slot, 1)
}
