import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { saveDiff, store, type UIState } from '../game/store'
import { chooseUpgrade, newGame, setPhase } from '../game/world'
import { audio } from '../game/audio'
import { DIFFS, EVOLVE, LAST_LEVEL, LEVELS, NOVA_COST, RARITY_COLOR, SPEAR_COST, type Difficulty } from '../game/config'
import { WEAPONS, W_RARITY_COLOR } from '../game/weapons'
import { FIRST_CLEAR_TICKETS, coinText } from '../game/meta'
import { TOUCH } from '../device'
import { TOUCH_TEXT } from '../theme/touch'
import { IconPause, RotateGate, TouchControls } from './TouchControls'
import { THEME, TITLE_STYLE, switchTheme } from '../theme'
import { Armory, Gacha, IconCoin, Wallet, openArsenal } from './Arsenal'
import { rich } from './rich'

const T = THEME.ui

const useUI = () => useSyncExternalStore(store.subscribe, store.get)

export function UI() {
  const ui = useUI()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ph = store.get().phase
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (ph === 'playing') setPhase('paused')
        else if (ph === 'paused') setPhase('playing')
        else if (ph === 'levels' && e.code === 'Escape') toTitle()
      }
      if (e.code === 'KeyM') toggleMute()
      if (e.code === 'KeyH') store.set({ showHelp: !store.get().showHelp })
      if (e.code === 'Enter' && ph === 'title') toLevels(TITLE_STYLE)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const inGame = ui.phase !== 'title' && ui.phase !== 'levels' && ui.phase !== 'armory' && ui.phase !== 'gacha'
  return (
    <>
      {inGame && <HUD ui={ui} />}
      <Vignettes ui={ui} />
      {ui.phase === 'title' && <Title />}
      {ui.phase === 'levels' && <LevelSelect ui={ui} />}
      {ui.phase === 'armory' && <Armory ui={ui} />}
      {ui.phase === 'gacha' && <Gacha ui={ui} />}
      {ui.phase === 'upgrade' && <Upgrade ui={ui} />}
      {ui.phase === 'paused' && <Pause ui={ui} />}
      {(ui.phase === 'dead' || ui.phase === 'victory') && <EndScreen ui={ui} />}
      <Corner ui={ui} />
      {TOUCH && <RotateGate />}
      <div className="watermark">Zlz0612</div>
    </>
  )
}

function start(level = store.get().level) {
  audio.init()
  audio.ui()
  newGame(level)
}
/** style：从开始菜单进入时选定画面风格（写实 / Demo 模式）；从结算界面返回时沿用当前风格 */
function toLevels(style?: 'real' | 'demo') {
  if (style) store.set({ style })
  audio.init()
  audio.ui()
  audio.stopMusic()
  // 默认选中最新解锁的关卡
  store.set({ level: Math.min(store.get().level, store.get().unlocked) })
  setPhase('levels')
}
function toTitle() {
  audio.stopMusic()
  store.set({ style: TITLE_STYLE }) // 标题背景固定用主题的默认画面
  setPhase('title')
}
function toggleMute() {
  const m = !store.get().muted
  audio.setMuted(m)
  store.set({ muted: m })
}

// ───────── 图标（内联 SVG，不用 emoji） ─────────
const IconSound = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" stroke="none" />
    {off ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
  </svg>
)
const IconLock = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <rect x="5" y="11" width="14" height="10" rx="1.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)

function Corner({ ui }: { ui: UIState }) {
  return (
    <div className="corner">
      {TOUCH && ui.phase === 'playing' && <button onClick={() => setPhase('paused')} aria-label={TOUCH_TEXT.pause}><IconPause /></button>}
      <button onClick={toggleMute} title={T.corner.mute} aria-label={ui.muted ? T.corner.muteOff : T.corner.muteOn}><IconSound off={ui.muted} /></button>
      <button onClick={() => store.set({ quality: ui.quality === 'high' ? 'low' : 'high' })} title={T.corner.quality}>
        {ui.quality === 'high' ? T.corner.high : T.corner.low}
      </button>
    </div>
  )
}

function Bar({ value, max, cls, marks, ticks }: { value: number; max: number; cls: string; marks?: number[]; ticks?: number }) {
  const r = Math.max(0, Math.min(1, value / max))
  // ticks：每 N 点一格刻度，方便一眼估算剩余血量
  const tickStyle = ticks ? { ['--tick' as string]: `${(ticks / max) * 100}%` } : undefined
  return (
    <div className={`bar ${cls}`} style={tickStyle}>
      <div className="bar-lag" style={{ transform: `scaleX(${r})` }} />
      <div className="bar-fill" style={{ transform: `scaleX(${r})` }} />
      {ticks && <div className="bar-ticks" />}
      {marks?.map((m) => <div key={m} className="bar-mark" style={{ left: `${(m / max) * 100}%` }} />)}
    </div>
  )
}

function HUD({ ui }: { ui: UIState }) {
  const evolveIdx = EVOLVE.filter((e) => ui.mass >= e.mass).length
  const stageName = THEME.stages[evolveIdx].name
  const next = EVOLVE[evolveIdx]
  const prev = evolveIdx === 0 ? 1 : EVOLVE[evolveIdx - 1].mass
  const evoProg = next ? (ui.mass - prev) / (next.mass - prev) : 1
  const hpR = ui.hp / ui.maxHp
  const lv = LEVELS[ui.level]
  const H = T.hud
  // 首领被吞掉之后到结算之前，仍然算在终局里
  const finale = !!ui.boss || ui.wave >= ui.waveTotal
  return (
    <div className="hud">
      <div className="hud-tl">
        <div className="logo-sm">{H.logo}</div>
        <div className="lvl">{H.level(lv.id, lv.name)}</div>
        <div className="wave">
          {finale ? H.finalWave : H.wave(ui.wave, ui.waveTotal - 1)}
          {!finale && ui.wave > 0 && <span className="left">{H.left} {ui.killsLeft}</span>}
        </div>
        <div className="kills">{H.kills} {ui.kills}<span className="hud-coin"><IconCoin />{ui.runCoins}</span></div>
        <div className="stage">
          <span className="stage-name">{stageName}</span>
          <span className="mass">{H.mass} ×{ui.mass.toFixed(2)}</span>
        </div>
        <div className="evo"><div style={{ transform: `scaleX(${Math.min(1, evoProg)})` }} /></div>
      </div>

      {ui.boss && (
        <div className="boss">
          <div className="boss-name">{ui.boss.name}{ui.boss.phase === 2 && <em> · {H.enraged}</em>}{ui.boss.stunned && <b> {H.broken}</b>}</div>
          <Bar value={ui.boss.hp} max={ui.boss.maxHp} cls="boss-hp" marks={[ui.boss.maxHp * 0.5]} />
          <div className="poise"><div style={{ transform: `scaleX(${ui.boss.poise})` }} /></div>
        </div>
      )}

      <div className="dock">
        <div className={`vitals ${hpR < 0.3 ? 'low' : ''}`}>
          <div className="vit-row hp-row">
            <span className="vit-label">{H.hp}</span>
            <Bar value={ui.hp} max={ui.maxHp} cls="hp" ticks={20} />
            <span className="vit-num"><b>{Math.ceil(ui.hp)}</b><i>/ {Math.round(ui.maxHp)}</i></span>
          </div>
          <div className="vit-row">
            <span className="vit-label">{H.blood}</span>
            <Bar value={ui.blood} max={100} cls="blood" marks={[NOVA_COST]} />
            <span className="vit-num"><b>{Math.floor(ui.blood)}</b><i>/ 100</i></span>
          </div>
        </div>
        {!TOUCH && <div className="skills">
          <Skill k={H.keyLeft} name={WEAPONS[ui.weapon].name} sub={H.comboHits(WEAPONS[ui.weapon].combo.length)} active />
          <Skill k={H.keyRight} name={H.spear} sub={H.cost(SPEAR_COST)} ready={ui.blood >= SPEAR_COST} cdv={ui.cds.spear} />
          <Skill k={H.keySpace} name={H.dash} sub={H.dashSub} cdv={ui.cds.dash} />
          <Skill k="F" name={H.devour} sub={H.devourSub} cdv={ui.cds.devour} />
          <Skill k="Q" name={H.nova} sub={H.cost(NOVA_COST)} ready={ui.blood >= NOVA_COST} glow={ui.blood >= NOVA_COST && ui.cds.nova[0] <= 0} cdv={ui.cds.nova} />
        </div>}
        {!TOUCH && ui.loadout.length > 1 && (
          <div className="wstrip" aria-label={H.weaponSlots}>
            {ui.loadout.map((id, i) => (
              <div key={id} className={`wslot ${ui.weapon === id ? 'on' : ''}`} style={{ ['--rc' as string]: W_RARITY_COLOR[WEAPONS[id].rarity] }}>
                <i>{i + 1}</i><b>{WEAPONS[id].icon}</b><span>{WEAPONS[id].name}</span>
              </div>
            ))}
            <div className="wslot-tip">1 / 2 / 3 · Tab</div>
          </div>
        )}
      </div>

      {ui.prompt && <div className="prompt">{ui.prompt}</div>}
      {ui.stunned && <div className="stunned">{H.stunned}</div>}

      {ui.combo >= 3 && (
        <div className="combo" key={ui.combo >= 50 ? 'c3' : ui.combo >= 20 ? 'c2' : 'c1'}>
          <div className="combo-n">×{ui.combo}</div>
          <div className="combo-t">{H.combo[ui.combo >= 50 ? 3 : ui.combo >= 20 ? 2 : ui.combo >= 10 ? 1 : 0]}</div>
          <div className="combo-bar"><div style={{ transform: `scaleX(${Math.max(0, ui.comboT / 3.2)})` }} /></div>
        </div>
      )}

      <Banner ui={ui} />
      {!TOUCH && ui.showHelp && ui.wave === 1 && <Help />}
      {TOUCH && ui.phase === 'playing' && <TouchControls ui={ui} />}
    </div>
  )
}

function Skill({ k, name, sub, ready = true, cdv, glow, active }: { k: string; name: string; sub: string; ready?: boolean; cdv?: [number, number]; glow?: boolean; active?: boolean }) {
  const left = cdv ? cdv[0] : 0
  const cd = cdv && left > 0 ? 1 - left / cdv[1] : 1
  const ok = ready && cd >= 1
  return (
    <div className={`skill ${ok ? '' : 'off'} ${glow ? 'glow' : ''} ${active ? 'act' : ''}`}>
      {cd < 1 && <div className="skill-cd" style={{ ['--cd' as string]: `${(1 - cd) * 360}deg` }} />}
      {left > 0.95 && <div className="skill-cdn">{Math.ceil(left)}</div>}
      <div className="skill-k">{k}</div>
      <div className="skill-name">{name}</div>
      <div className="skill-sub">{sub}</div>
    </div>
  )
}

function Banner({ ui }: { ui: UIState }) {
  const [show, setShow] = useState<UIState['banner']>(null)
  useEffect(() => {
    if (!ui.banner) return
    setShow(ui.banner)
    const t = setTimeout(() => setShow(null), ui.banner.kind === 'boss' ? 3600 : 2800)
    return () => clearTimeout(t)
  }, [ui.banner?.id])
  if (!show) return null
  return (
    <div className={`banner b-${show.kind}`} key={show.id}>
      <div className="banner-title">{show.title}</div>
      <div className="banner-sub">{show.sub}</div>
    </div>
  )
}

function Help() {
  const [hide, setHide] = useState(false)
  useEffect(() => { const t = setTimeout(() => setHide(true), 16000); return () => clearTimeout(t) }, [])
  if (hide) return null
  return (
    <div className="help">
      <div className="help-t">{T.help.title} <span>{T.help.hide}</span></div>
      {T.help.rows.map((r) => <div key={r}>{rich(r)}</div>)}
    </div>
  )
}

function Vignettes({ ui }: { ui: UIState }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || ui.hurtPulse === 0) return
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit')
  }, [ui.hurtPulse])
  const low = ui.phase === 'playing' && ui.hp / ui.maxHp < 0.3
  return (
    <>
      <div ref={ref} className="vig-hurt" />
      {low && <div className="vig-low" />}
    </>
  )
}

function Diff() {
  const cur = useSyncExternalStore(store.subscribe, () => store.get().difficulty)
  return (
    <div className="diff" role="radiogroup" aria-label={T.levels.diff}>
      {(Object.keys(DIFFS) as Difficulty[]).map((d) => (
        <button key={d} role="radio" aria-checked={cur === d} className={`diff-b d-${d} ${cur === d ? 'on' : ''}`}
          onClick={() => { audio.init(); audio.ui(); store.set({ difficulty: d }); saveDiff(d) }}>
          <b>{DIFFS[d].name}</b><span>{DIFFS[d].desc}</span>
        </button>
      ))}
    </div>
  )
}

function Title() {
  return (
    <div className="title">
      <div className="title-inner">
        <div className="title-cn">{T.title.name}</div>
        <div className="title-en">{T.title.en}</div>
        <div className="title-tag">{T.title.tag}</div>
        <button className="btn-start" onClick={() => toLevels(TITLE_STYLE)} autoFocus>{T.title.start}</button>
        {T.title.demo && (
          <button className="btn-demo" onClick={() => toLevels('demo')}>
            {T.title.demo.name}<span>{T.title.demo.sub}</span>
          </button>
        )}
        <div className="title-meta">
          {T.title.meta.map((m) => <span key={m}>{m}</span>)}
        </div>
        <div className="title-keys">
          {T.title.keys.map((k) => <div key={k}>{rich(k)}</div>)}
        </div>
        {TOUCH && !matchMedia('(display-mode: standalone)').matches && <div className="title-warn">{TOUCH_TEXT.hint}</div>}
      </div>
      <button className="btn-theme" onClick={switchTheme}>{THEME.switchTo.label}</button>
      <div className="credit">{T.title.credit}</div>
    </div>
  )
}

function LevelSelect({ ui }: { ui: UIState }) {
  const sel = Math.min(ui.level, ui.unlocked)
  const lv = LEVELS[sel]
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = store.get()
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { if (s.level < s.unlocked) { audio.ui(); store.set({ level: s.level + 1 }) } }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') { if (s.level > 0) { audio.ui(); store.set({ level: s.level - 1 }) } }
      if (e.code === 'Enter') start(Math.min(s.level, s.unlocked))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="levels">
      <div className="lv-bar">
        <Wallet meta={ui.meta} />
        <button className="btn-ghost sm" onClick={() => openArsenal('armory')}>{T.arsenal.armory}</button>
        <button className={`btn-ghost sm ${ui.meta.tickets > 0 ? 'hot' : ''}`} onClick={() => openArsenal('gacha')}>{T.arsenal.gacha}{ui.meta.tickets > 0 && <em>{ui.meta.tickets}</em>}</button>
      </div>
      <div className="lv-head">
        <div className="lv-title">{T.levels.title}{T.title.demo && ui.style === 'demo' && <span className="lv-mode">{T.title.demo.name}</span>}</div>
        <div className="lv-sub">{T.levels.sub}</div>
      </div>
      <div className="lv-list">
        {LEVELS.map((L, i) => {
          const locked = i > ui.unlocked
          return (
            <button key={L.id} className={`lv-card ${locked ? 'locked' : ''} ${i === sel ? 'on' : ''} ${ui.justUnlocked === i ? 'fresh' : ''}`}
              style={{ ['--lv' as string]: L.atmos.rim, animationDelay: `${i * 70}ms` }}
              disabled={locked} aria-disabled={locked}
              onClick={() => { if (!locked) { audio.ui(); store.set({ level: i }) } }}
              onDoubleClick={() => { if (!locked) start(i) }}>
              <div className="lv-no">{String(L.id).padStart(2, '0')}</div>
              <div className="lv-name">{L.closed ? T.levels.closed : L.name}</div>
              <div className="lv-place">{L.place}</div>
              {!L.closed && <>
                <div className="lv-desc">{locked ? T.levels.locked(LEVELS[i - 1].name) : L.desc}</div>
                {!locked && <div className="lv-meta"><span>{L.size}</span><span>{L.feature}</span></div>}
                <div className="lv-foot">
                  {T.levels.foot(L.waves.length, L.hp.toFixed(1), L.coin)}
                  {!ui.meta.cleared.includes(i) && <span className="lv-first">{T.levels.firstClear(FIRST_CLEAR_TICKETS[i])}</span>}
                </div>
              </>}
              {locked && <div className="lv-lock"><IconLock /></div>}
            </button>
          )
        })}
      </div>
      <Diff />
      <div className="lv-loadout">
        {T.levels.loadout}{ui.meta.loadout.map((id, i) => <span key={id} style={{ color: W_RARITY_COLOR[WEAPONS[id].rarity] }}>{i + 1}·{WEAPONS[id].name}</span>)}
      </div>
      <div className="lv-actions">
        <button className="btn-ghost" onClick={toTitle}>{T.levels.back}</button>
        <button className="btn-start sm" onClick={() => start(sel)}>{T.levels.go(lv.name)}</button>
      </div>
    </div>
  )
}

function Upgrade({ ui }: { ui: UIState }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code)
      if (i >= 0 && ui.choices[i]) chooseUpgrade(ui.choices[i].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.choices])
  return (
    <div className="modal upgrade">
      <div className="up-title">{T.upgrade.title}</div>
      <div className="up-sub">{T.upgrade.sub}</div>
      <div className="cards">
        {ui.choices.map((c, i) => (
          <button key={c.id} className={`card r-${c.rarity}`} style={{ ['--rc' as string]: RARITY_COLOR[c.rarity], animationDelay: `${i * 80}ms` }} onClick={() => chooseUpgrade(c.id)}>
            <div className="card-icon"><span>{c.icon}</span></div>
            <div className="card-name">{c.name}</div>
            <div className="card-desc">{c.desc}</div>
            <div className="card-foot">{T.upgrade.rarity[c.rarity]}{(ui.owned[c.id] ?? 0) > 0 && ` · ${T.upgrade.owned(ui.owned[c.id])}`}</div>
            <div className="card-key">{i + 1}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

function Pause({ ui }: { ui: UIState }) {
  return (
    <div className="modal pause">
      <div className="up-title">{T.pause.title}</div>
      <div className="up-sub">{T.hud.level(LEVELS[ui.level].id, LEVELS[ui.level].name)} · {DIFFS[ui.difficulty].name}</div>
      <Wallet meta={ui.meta} />
      <div className="menu">
        <button className="primary" onClick={() => { audio.init(); setPhase('playing') }} autoFocus>{T.pause.resume}</button>
        <div className="pause-arsenal">
          <button onClick={() => openArsenal('armory')}>{T.pause.armory}</button>
          <button className={ui.meta.tickets > 0 ? 'hot' : ''} onClick={() => openArsenal('gacha')}>
            {T.arsenal.gacha}{ui.meta.tickets > 0 && <em>{ui.meta.tickets}</em>}
          </button>
        </div>
        <button onClick={() => start()}>{T.pause.restart}</button>
        <button onClick={() => toLevels()}>{T.pause.levels}</button>
        <button onClick={toTitle}>{T.pause.toTitle}</button>
      </div>
    </div>
  )
}

function fmt(t: number) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function EndScreen({ ui }: { ui: UIState }) {
  const win = ui.phase === 'victory'
  const s = ui.stats
  const score = Math.round((s.kills * 10 + s.devours * 40 + s.maxCombo * 15 + Math.round(s.maxMass * 300) + (win ? 2000 : 0)) * DIFFS[ui.difficulty].score * (1 + ui.level * 0.25))
  const grade = win ? gradeOf(score, s.time) : score > 2200 ? 'B' : 'C'
  const nextLv = win && ui.level < LAST_LEVEL && ui.level + 1 <= ui.unlocked ? LEVELS[ui.level + 1] : null
  const E = T.end
  const head = !win ? E.lose : ui.level < LAST_LEVEL ? E.win : E.winFinal
  return (
    <div className={`modal end ${win ? 'win' : 'lose'}`}>
      <div className="end-title">{head.title}</div>
      <div className="end-sub">{head.sub}</div>
      <div className="loot">
        <span><IconCoin /> {E.coins} <b>+{ui.runCoins}</b></span>
        {ui.runTickets > 0 && <span className="loot-t">{E.firstClear} · {E.tickets} <b>+{ui.runTickets}</b></span>}
        <span className="loot-w">{E.owned} <IconCoin /> {coinText(ui.meta)} · {E.tickets} {ui.meta.tickets}</span>
      </div>
      {ui.justUnlocked >= 0 && <div className="unlock-note">{E.unlocked(LEVELS[ui.justUnlocked].id, LEVELS[ui.justUnlocked].name)}</div>}
      <div className="stats">
        <div><span>{E.time}</span><b>{fmt(s.time)}</b></div>
        <div><span>{E.kills}</span><b>{s.kills}</b></div>
        <div><span>{E.devours}</span><b>{s.devours}</b></div>
        <div><span>{E.maxCombo}</span><b>{s.maxCombo}</b></div>
        <div><span>{E.maxMass}</span><b>×{s.maxMass.toFixed(2)}</b></div>
        <div><span>{E.damage}</span><b>{Math.round(s.damage)}</b></div>
      </div>
      <div className="score">{LEVELS[ui.level].name} · {DIFFS[ui.difficulty].name} · {E.score} <b>{score}</b> <em className="grade">{grade}</em></div>
      <div className="menu">
        {nextLv && <button className="primary" onClick={() => start(ui.level + 1)} autoFocus>{E.next(nextLv.name)}</button>}
        <button className={nextLv ? '' : 'primary'} onClick={() => start()}>{win ? E.againWin : E.againLose}</button>
        <button onClick={() => toLevels()}>{T.pause.levels}</button>
        <button onClick={() => { audio.stopMusic(); openArsenal(ui.meta.tickets > 0 ? 'gacha' : 'armory') }}>{ui.meta.tickets > 0 ? E.gachaReady(ui.meta.tickets) : T.arsenal.armory}</button>
        <button onClick={toTitle}>{T.pause.toTitle}</button>
      </div>
    </div>
  )
}

function gradeOf(score: number, time: number) {
  const v = score + Math.max(0, 600 - time) * 4
  return v > 7000 ? 'S' : v > 5200 ? 'A' : v > 3800 ? 'B' : 'C'
}
