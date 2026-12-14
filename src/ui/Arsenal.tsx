// 局外界面：武器库（查看 / 配置出战槽位）与血契祭坛（金币兑换抽卡次数 → 抽武器）
import { useEffect, useRef, useState } from 'react'
import { store, type UIState } from '../game/store'
import { setPhase, syncLoadout } from '../game/world'
import { audio } from '../game/audio'
import {
  DUP_REFUND, GACHA_RATES, MAX_SLOTS, PITY, TICKET_10_COST, TICKET_COST, buyTickets, cloneMeta, drawOnce, equip, saveMeta, unequip, type DrawResult, type Meta,
} from '../game/meta'
import { MAX_REFINE, RARITY_NAME, WEAPONS, WEAPON_LIST, W_RARITY_COLOR, refineMul, type WeaponDef, type WeaponId } from '../game/weapons'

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
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#ffc040" stroke="#7a4a00" strokeWidth="1.5" /><circle cx="12" cy="12" r="5.5" fill="none" stroke="#b87800" strokeWidth="1.2" /></svg>
)
export const IconTicket = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" /><path d="M14 7v10" strokeDasharray="2 2" /></svg>
)

export function Wallet({ meta }: { meta: Meta }) {
  return (
    <div className="wallet">
      <span title="金币：击杀敌人掉落"><IconCoin /><b>{meta.coins}</b></span>
      <span title="抽卡次数" className="w-ticket"><IconTicket /><b>{meta.tickets}</b></span>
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
        <div className="ars-title">武器库</div>
        <Wallet meta={m} />
        <div className="ars-top-btns">
          <button className="btn-ghost sm" onClick={() => openArsenal('gacha')}>血契祭坛 · 抽卡</button>
          <button className="btn-ghost sm" onClick={goBack}>返回 [Esc]</button>
        </div>
      </div>

      <div className="slots" role="radiogroup" aria-label="出战槽位">
        {Array.from({ length: MAX_SLOTS }, (_, i) => {
          const id = m.loadout[i]
          const d = id ? WEAPONS[id] : null
          return (
            <button key={i} role="radio" aria-checked={slot === i} className={`slot ${slot === i ? 'on' : ''} ${d ? '' : 'empty'}`}
              style={d ? { ['--rc' as string]: W_RARITY_COLOR[d.rarity] } : undefined}
              onClick={() => { audio.ui(); setSlot(i); if (id) setSel(id) }}>
              <span className="slot-k">{i + 1}</span>
              {d ? <><span className="slot-icon">{d.icon}</span><span className="slot-name">{d.name}</span></> : <span className="slot-name">空槽位</span>}
              {d && m.loadout.length > 1 && (
                <span className="slot-x" role="button" aria-label={`卸下${d.name}`} onClick={(e) => { e.stopPropagation(); audio.ui(); commit((mm) => unequip(mm, i)) }}>×</span>
              )}
            </button>
          )
        })}
        <div className="slots-tip">选中槽位，再点下方武器装备 · 局内按 1 / 2 / 3 或 Tab 切换</div>
      </div>

      <div className="ars-body">
        <div className="wgrid">
          {WEAPON_LIST.map((d) => {
            const own = m.weapons[d.id] ?? 0
            return (
              <button key={d.id} className={`wcard ${own ? '' : 'locked'} ${sel === d.id ? 'on' : ''}`} style={{ ['--rc' as string]: W_RARITY_COLOR[d.rarity] }}
                onClick={() => pickWeapon(d.id)} onDoubleClick={() => { if (own) { setSel(d.id); commit((mm) => equip(mm, Math.min(slot, mm.loadout.length), d.id)); audio.pick() } }}>
                <div className="wcard-icon"><span>{d.icon}</span></div>
                <div className="wcard-name">{own ? d.name : '？？？'}</div>
                <div className="wcard-r">{RARITY_NAME[d.rarity]}{own > 1 && ` · 精炼 ${own}`}</div>
                {m.loadout.includes(d.id) && <div className="wcard-eq">{m.loadout.indexOf(d.id) + 1}</div>}
              </button>
            )
          })}
        </div>
        <div className="wdetail" style={{ ['--rc' as string]: W_RARITY_COLOR[w.rarity] }}>
          <div className="wd-head">
            <div className="wd-icon"><span>{w.icon}</span></div>
            <div>
              <div className="wd-name">{lv ? w.name : `${w.name}（未解锁）`}</div>
              <div className="wd-r">{RARITY_NAME[w.rarity]} · {w.style}</div>
            </div>
          </div>
          <p className="wd-desc">{w.desc}</p>
          <dl className="wd-stats">
            <div><dt>连段</dt><dd>{w.combo.length} 段</dd></div>
            <div><dt>每段伤害</dt><dd>{comboText(w)}</dd></div>
            <div><dt>出招移速</dt><dd>{Math.round(w.moveMul * 100)}%</dd></div>
            <div><dt>精炼</dt><dd>{lv ? `${lv} / ${MAX_REFINE}（伤害 ×${refineMul(lv).toFixed(1)}）` : '—'}</dd></div>
            {w.lifesteal > 0 && <div><dt>吸血</dt><dd>{Math.round(w.lifesteal * 100)}%</dd></div>}
            {w.crit > 0 && <div><dt>额外暴击</dt><dd>+{Math.round(w.crit * 100)}%</dd></div>}
            {w.pierceArmor && <div><dt>破甲</dt><dd>无视精英护甲</dd></div>}
            {!w.cutBullets && <div><dt>注意</dt><dd>不能斩断子弹</dd></div>}
          </dl>
          {lv ? (
            <button className="btn-start sm wd-btn" onClick={doEquip} disabled={equippedAt === slot}>
              {equippedAt === slot ? `已在槽位 ${slot + 1}` : `装备到槽位 ${Math.min(slot, m.loadout.length) + 1}`}
            </button>
          ) : (
            <button className="btn-ghost wd-btn" onClick={() => openArsenal('gacha')}>去血契祭坛抽取</button>
          )}
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════ 血契祭坛（抽卡） ═══════════════════════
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
        <div className="ars-title">血契祭坛</div>
        <Wallet meta={m} />
        <div className="ars-top-btns">
          <button className="btn-ghost sm" onClick={() => openArsenal('armory')}>武器库</button>
          <button className="btn-ghost sm" onClick={goBack}>返回 [Esc]</button>
        </div>
      </div>

      <div className="altar">
        <div className="altar-ring" aria-hidden="true"><div /><div /><div /></div>
        <div className="altar-info">
          <div className="altar-sub">献上金币换取抽卡次数，从血契中唤醒新的武器。</div>
          <div className="altar-rates">
            <span style={{ color: W_RARITY_COLOR.legend }}>传说 {Math.round(GACHA_RATES.legend * 100)}%</span>
            <span style={{ color: W_RARITY_COLOR.epic }}>史诗 {Math.round(GACHA_RATES.epic * 100)}%</span>
            <span style={{ color: W_RARITY_COLOR.rare }}>稀有 {Math.round(GACHA_RATES.rare * 100)}%</span>
          </div>
          <div className="altar-pity">再抽 <b>{left}</b> 次内必出史诗及以上 · 未拥有的武器出现概率 ×3 · 已收集 {owned} / {WEAPON_LIST.length}</div>
          <div className="altar-pity">重复获得：精炼 +1（伤害 +10%，最高 {MAX_REFINE} 级），满级返还 {DUP_REFUND} 金币</div>
        </div>
        <div className="altar-actions">
          <div className="altar-col">
            <button className="btn-ghost" onClick={() => buy(1)} disabled={m.coins < TICKET_COST}>兑换 1 次<small><IconCoin /> {TICKET_COST}</small></button>
            <button className="btn-ghost" onClick={() => buy(10)} disabled={m.coins < TICKET_10_COST}>兑换 10 次<small><IconCoin /> {TICKET_10_COST}（九折）</small></button>
          </div>
          <div className="altar-col">
            <button className="btn-start sm" onClick={() => draw(1)} disabled={m.tickets < 1}>抽 1 次</button>
            <button className="btn-start sm" onClick={() => draw(10)} disabled={m.tickets < 10}>抽 10 次</button>
          </div>
        </div>
        {m.tickets < 1 && m.coins < TICKET_COST && <div className="altar-hint">金币不足：在关卡中击杀敌人收集金币，首次通关还会赠送抽卡次数。</div>}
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
                    {r.isNew && <div className="rcard-new">NEW</div>}
                    <div className="wcard-icon"><span>{d.icon}</span></div>
                    <div className="rcard-name">{d.name}</div>
                    <div className="rcard-r">{RARITY_NAME[d.rarity]}</div>
                    <div className="rcard-res">{r.isNew ? '解锁新武器' : r.refund ? `精炼已满 · +${r.refund} 金币` : `精炼 → ${r.level}`}</div>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="reveal-tip">点击任意处继续</div>
        </div>
      )}
    </div>
  )
}
