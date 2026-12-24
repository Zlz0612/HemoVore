// 局外界面：武器库（查看 / 配置出战槽位）与抽卡（金币兑换抽卡次数 → 抽武器）。文字都来自主题
import { useEffect, useRef, useState } from 'react'
import { store, type UIState } from '../game/store'
import { setPhase, syncLoadout } from '../game/world'
import { audio } from '../game/audio'
import {
  DUP_REFUND, GACHA_RATES, MAX_SLOTS, PITY, TICKET_10_COST, TICKET_COST, buyTickets, canAfford, cloneMeta, coinText, drawOnce, equip, saveMeta, unequip, type DrawResult, type Meta,
} from '../game/meta'
import { MAX_REFINE, RARITY_NAME, WEAPONS, WEAPON_LIST, W_RARITY_COLOR, refineMul, type WeaponDef, type WeaponId } from '../game/weapons'
import { THEME } from '../theme'
import { rich } from './rich'

const A = THEME.ui.arsenal, G = THEME.ui.gacha, PICKUP = THEME.colors.pickup

function commit(fn: (m: Meta) => boolean | void) {
  const m = cloneMeta(store.get().meta)
  if (fn(m) === false) return false
  saveMeta(m)
  store.set({ meta: m })
  return true
}

export function openArsenal(phase: 'armory' | 'gacha') {
  audio.init(); audio.ui()
  const cur = store.get().phase
  if (cur !== 'armory' && cur !== 'gacha') store.set({ back: cur })
  store.set({ gacha: null })
  setPhase(phase)
}
function goBack() {
  audio.ui()
  store.set({ gacha: null })
  const back = store.get().back
  // 局内（暂停菜单）打开的：回到暂停菜单前先按新配置换装
  if (back === 'paused') syncLoadout()
  setPhase(back === 'armory' || back === 'gacha' ? 'levels' : back)
}

export const IconCoin = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    {PICKUP.shape === 'gem'
      ? <><path d="M12 2 19 9.5 12 22 5 9.5z" fill={PICKUP.color} stroke={PICKUP.line} strokeWidth="1.5" strokeLinejoin="round" /><path d="M5 9.5h14M12 2v20" fill="none" stroke={PICKUP.line} strokeWidth="1" /></>
      : <><circle cx="12" cy="12" r="9" fill={PICKUP.color} stroke={PICKUP.line} strokeWidth="1.5" /><circle cx="12" cy="12" r="5.5" fill="none" stroke="#b87800" strokeWidth="1.2" /></>}
  </svg>
)
export const IconTicket = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" /><path d="M14 7v10" strokeDasharray="2 2" /></svg>
)

export function Wallet({ meta }: { meta: Meta }) {
  return (
    <div className="wallet">
      <span title={A.coinTip}><IconCoin /><b>{coinText(meta)}</b></span>
      <span title={A.ticketTip} className="w-ticket"><IconTicket /><b>{meta.tickets}</b></span>
    </div>
  )
}

function comboText(w: WeaponDef) {
  return w.combo.map((c) => (c.shots ? `${c.shots.n > 1 ? `${c.shots.n}×` : ''}${c.dmg}` : String(c.dmg))).join(' / ')
}

// ═══════════════════════ 武器库 ═══════════════════════
export function Armory({ ui }: { ui: UIState }) {
  const m = ui.meta
  const [slot, setSlot] = useState(0)
  const [sel, setSel] = useState<WeaponId>(m.loadout[0] ?? 'claw')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Escape') goBack() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const w = WEAPONS[sel]
  const lv = m.weapons[sel] ?? 0
  const pickWeapon = (id: WeaponId) => {
    audio.ui(); setSel(id)
  }
  const doEquip = () => {
    if (!lv) return
    audio.pick()
    commit((mm) => equip(mm, Math.min(slot, mm.loadout.length), sel))
    setSlot((s) => Math.min(MAX_SLOTS - 1, s + 1))
  }
  const equippedAt = m.loadout.indexOf(sel)
  return (
    <div className="arsenal">
      <div className="ars-top">
        <div className="ars-title">{A.armory}</div>
        <Wallet meta={m} />
        <div className="ars-top-btns">
          <button className="btn-ghost sm" onClick={() => openArsenal('gacha')}>{A.toGacha}</button>
          <button className="btn-ghost sm" onClick={goBack}>{A.back}</button>
        </div>
      </div>

      <div className="slots" role="radiogroup" aria-label={A.slots}>
        {Array.from({ length: MAX_SLOTS }, (_, i) => {
          const id = m.loadout[i]
          const d = id ? WEAPONS[id] : null
          return (
            <button key={i} role="radio" aria-checked={slot === i} className={`slot ${slot === i ? 'on' : ''} ${d ? '' : 'empty'}`}
              style={d ? { ['--rc' as string]: W_RARITY_COLOR[d.rarity] } : undefined}
              onClick={() => { audio.ui(); setSlot(i); if (id) setSel(id) }}>
              <span className="slot-k">{i + 1}</span>
              {d ? <><span className="slot-icon">{d.icon}</span><span className="slot-name">{d.name}</span></> : <span className="slot-name">{A.emptySlot}</span>}
              {d && m.loadout.length > 1 && (
                <span className="slot-x" role="button" aria-label={A.unequip(d.name)} onClick={(e) => { e.stopPropagation(); audio.ui(); commit((mm) => unequip(mm, i)) }}>×</span>
              )}
            </button>
          )
        })}
        <div className="slots-tip">{A.slotsTip}</div>
      </div>

      <div className="ars-body">
        <div className="wgrid">
          {WEAPON_LIST.map((d) => {
            const own = m.weapons[d.id] ?? 0
            return (
              <button key={d.id} className={`wcard ${own ? '' : 'locked'} ${sel === d.id ? 'on' : ''}`} style={{ ['--rc' as string]: W_RARITY_COLOR[d.rarity] }}
                onClick={() => pickWeapon(d.id)} onDoubleClick={() => { if (own) { setSel(d.id); commit((mm) => equip(mm, Math.min(slot, mm.loadout.length), d.id)); audio.pick() } }}>
                <div className="wcard-icon"><span>{d.icon}</span></div>
                <div className="wcard-name">{own ? d.name : A.unknown}</div>
                <div className="wcard-r">{RARITY_NAME[d.rarity]}{own > 1 && ` · ${A.refineLv(own)}`}</div>
                {m.loadout.includes(d.id) && <div className="wcard-eq">{m.loadout.indexOf(d.id) + 1}</div>}
              </button>
            )
          })}
        </div>
        <div className="wdetail" style={{ ['--rc' as string]: W_RARITY_COLOR[w.rarity] }}>
          <div className="wd-head">
            <div className="wd-icon"><span>{w.icon}</span></div>
            <div>
              <div className="wd-name">{lv ? w.name : A.notOwned(w.name)}</div>
              <div className="wd-r">{RARITY_NAME[w.rarity]} · {w.style}</div>
            </div>
          </div>
          <p className="wd-desc">{w.desc}</p>
          <dl className="wd-stats">
            <div><dt>{A.combo}</dt><dd>{A.comboN(w.combo.length)}</dd></div>
            <div><dt>{A.dmg}</dt><dd>{comboText(w)}</dd></div>
            <div><dt>{A.moveMul}</dt><dd>{Math.round(w.moveMul * 100)}%</dd></div>
            <div><dt>{A.refine}</dt><dd>{lv ? A.refineVal(lv, MAX_REFINE, refineMul(lv).toFixed(1)) : '—'}</dd></div>
            {w.lifesteal > 0 && <div><dt>{A.lifesteal}</dt><dd>{Math.round(w.lifesteal * 100)}%</dd></div>}
            {w.crit > 0 && <div><dt>{A.crit}</dt><dd>+{Math.round(w.crit * 100)}%</dd></div>}
            {w.pierceArmor && <div><dt>{A.pierce}</dt><dd>{A.pierceVal}</dd></div>}
            {!w.cutBullets && <div><dt>{A.note}</dt><dd>{A.noCut}</dd></div>}
          </dl>
          {lv ? (
            <button className="btn-start sm wd-btn" onClick={doEquip} disabled={equippedAt === slot}>
              {equippedAt === slot ? A.equipped(slot + 1) : A.equip(Math.min(slot, m.loadout.length) + 1)}
            </button>
          ) : (
            <button className="btn-ghost wd-btn" onClick={() => openArsenal('gacha')}>{A.goGacha}</button>
          )}
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════ 抽卡 ═══════════════════════
const TIER = { base: 0, rare: 1, epic: 2, legend: 3 } as const

export function Gacha({ ui }: { ui: UIState }) {
  const m = ui.meta
  const timers = useRef<number[]>([])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { if (store.get().gacha) store.set({ gacha: null }); else goBack() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); timers.current.forEach(clearTimeout) }
  }, [])
  const buy = (n: 1 | 10) => {
    audio.init()
    if (commit((mm) => buyTickets(mm, n))) audio.pick(); else audio.ui()
  }
  const draw = (n: 1 | 10) => {
    audio.init()
    if (m.tickets < n) { audio.ui(); return }
    const res: DrawResult[] = []
    commit((mm) => { for (let i = 0; i < n; i++) res.push(drawOnce(mm)) })
    store.set({ gacha: res })
    timers.current.forEach(clearTimeout)
    timers.current = res.map((r, i) => window.setTimeout(() => audio.reveal(TIER[WEAPONS[r.id].rarity]), 350 + i * 140))
  }
  const left = Math.max(1, PITY - m.pity)
  const owned = WEAPON_LIST.filter((w) => m.weapons[w.id]).length
  return (
    <div className="arsenal gacha">
      <div className="ars-top">
        <div className="ars-title">{A.gacha}</div>
        <Wallet meta={m} />
        <div className="ars-top-btns">
          <button className="btn-ghost sm" onClick={() => openArsenal('armory')}>{A.armory}</button>
          <button className="btn-ghost sm" onClick={goBack}>{A.back}</button>
        </div>
      </div>

      <div className="altar">
        <div className="altar-ring" aria-hidden="true"><div /><div /><div /></div>
        <div className="altar-info">
          <div className="altar-sub">{G.intro}</div>
          <div className="altar-rates">
            <span style={{ color: W_RARITY_COLOR.legend }}>{RARITY_NAME.legend} {Math.round(GACHA_RATES.legend * 100)}%</span>
            <span style={{ color: W_RARITY_COLOR.epic }}>{RARITY_NAME.epic} {Math.round(GACHA_RATES.epic * 100)}%</span>
            <span style={{ color: W_RARITY_COLOR.rare }}>{RARITY_NAME.rare} {Math.round(GACHA_RATES.rare * 100)}%</span>
          </div>
          <div className="altar-pity">{rich(G.pity(left, owned, WEAPON_LIST.length))}</div>
          <div className="altar-pity">{G.dup(MAX_REFINE, DUP_REFUND)}</div>
        </div>
        <div className="altar-actions">
          <div className="altar-col">
            <button className="btn-ghost" onClick={() => buy(1)} disabled={!canAfford(m, TICKET_COST)}>{G.buy1}<small><IconCoin /> {TICKET_COST}</small></button>
            <button className="btn-ghost" onClick={() => buy(10)} disabled={!canAfford(m, TICKET_10_COST)}>{G.buy10}<small><IconCoin /> {TICKET_10_COST}{G.discount}</small></button>
          </div>
          <div className="altar-col">
            <button className="btn-start sm" onClick={() => draw(1)} disabled={m.tickets < 1}>{G.draw1}</button>
            <button className="btn-start sm" onClick={() => draw(10)} disabled={m.tickets < 10}>{G.draw10}</button>
          </div>
        </div>
        {m.tickets < 1 && !canAfford(m, TICKET_COST) && <div className="altar-hint">{G.poor}</div>}
      </div>

      {ui.gacha && (
        <div className="reveal" onClick={() => store.set({ gacha: null })}>
          <div className={`reveal-grid n${ui.gacha.length}`}>
            {ui.gacha.map((r, i) => {
              const d = WEAPONS[r.id]
              return (
                <div key={i} className={`rcard t${TIER[d.rarity]}`} style={{ ['--rc' as string]: W_RARITY_COLOR[d.rarity], animationDelay: `${250 + i * 140}ms` }}>
                  <div className="rcard-back" />
                  <div className="rcard-front">
                    {r.isNew && <div className="rcard-new">{G.isNew}</div>}
                    <div className="wcard-icon"><span>{d.icon}</span></div>
                    <div className="rcard-name">{d.name}</div>
                    <div className="rcard-r">{RARITY_NAME[d.rarity]}</div>
                    <div className="rcard-res">{r.isNew ? G.newWeapon : r.refund ? G.maxed(r.refund) : G.refined(r.level)}</div>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="reveal-tip">{G.next}</div>
        </div>
      )}
    </div>
  )
}
