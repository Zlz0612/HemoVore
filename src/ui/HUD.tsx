import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { store, type UIState } from '../game/store'
import { chooseUpgrade, newGame, setPhase } from '../game/world'
import { audio } from '../game/audio'
import { DIFFS, EVOLVE, LEVELS, NOVA_COST, RARITY_COLOR, SPEAR_COST, type Difficulty } from '../game/config'
import { WEAPONS, W_RARITY_COLOR } from '../game/weapons'
import { FIRST_CLEAR_TICKETS } from '../game/meta'
import { Armory, Gacha, IconCoin, Wallet, openArsenal } from './Arsenal'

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
      if (e.code === 'Enter' && ph === 'title') toLevels('real')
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
  store.set({ style: 'real' }) // 标题背景始终展示写实版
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
      <button onClick={toggleMute} title="静音 [M]" aria-label={ui.muted ? '取消静音' : '静音'}><IconSound off={ui.muted} /></button>
      <button onClick={() => store.set({ quality: ui.quality === 'high' ? 'low' : 'high' })} title="画质（性能不足时会自动降级）">
        {ui.quality === 'high' ? '高画质' : '流畅'}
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
  const stageName = ['一阶 · 新生', ...EVOLVE.map((e) => e.name)][evolveIdx]
  const next = EVOLVE[evolveIdx]
  const prev = evolveIdx === 0 ? 1 : EVOLVE[evolveIdx - 1].mass
  const evoProg = next ? (ui.mass - prev) / (next.mass - prev) : 1
  const hpR = ui.hp / ui.maxHp
  const lv = LEVELS[ui.level]
  return (
    <div className="hud">
      <div className="hud-tl">
        <div className="logo-sm">血噬</div>
        <div className="lvl">第 {lv.id} 关 · {lv.name}</div>
        <div className="wave">
          {ui.boss ? '终夜 · 净化者' : `第 ${ui.wave} / ${ui.waveTotal - 1} 夜`}
          {!ui.boss && ui.wave > 0 && <span className="left">剩余 {ui.killsLeft}</span>}
        </div>
        <div className="kills">屠戮 {ui.kills}<span className="hud-coin"><IconCoin />{ui.runCoins}</span></div>
        <div className="stage">
          <span className="stage-name">{stageName}</span>
          <span className="mass">体型 ×{ui.mass.toFixed(2)}</span>
        </div>
        <div className="evo"><div style={{ transform: `scaleX(${Math.min(1, evoProg)})` }} /></div>
      </div>

      {ui.boss && (
        <div className="boss">
          <div className="boss-name">{ui.boss.name}{ui.boss.phase === 2 && <em> · 狂暴</em>}{ui.boss.stunned && <b> 破防</b>}</div>
          <Bar value={ui.boss.hp} max={ui.boss.maxHp} cls="boss-hp" marks={[ui.boss.maxHp * 0.5]} />
          <div className="poise"><div style={{ transform: `scaleX(${ui.boss.poise})` }} /></div>
        </div>
      )}

      <div className="dock">
        <div className={`vitals ${hpR < 0.3 ? 'low' : ''}`}>
          <div className="vit-row hp-row">
            <span className="vit-label">生命</span>
            <Bar value={ui.hp} max={ui.maxHp} cls="hp" ticks={20} />
            <span className="vit-num"><b>{Math.ceil(ui.hp)}</b><i>/ {Math.round(ui.maxHp)}</i></span>
          </div>
          <div className="vit-row">
            <span className="vit-label">血</span>
            <Bar value={ui.blood} max={100} cls="blood" marks={[NOVA_COST]} />
            <span className="vit-num"><b>{Math.floor(ui.blood)}</b><i>/ 100</i></span>
          </div>
        </div>
        <div className="skills">
          <Skill k="左键" name={WEAPONS[ui.weapon].name} sub={`${WEAPONS[ui.weapon].combo.length} 段连击`} active />
          <Skill k="右键" name="血矛" sub={`耗血 ${SPEAR_COST}`} ready={ui.blood >= SPEAR_COST} cdv={ui.cds.spear} />
          <Skill k="空格" name="冲刺" sub="无敌帧" cdv={ui.cds.dash} />
          <Skill k="F" name="吞噬" sub="回血·成长" cdv={ui.cds.devour} />
          <Skill k="Q" name="血爆" sub={`耗血 ${NOVA_COST}`} ready={ui.blood >= NOVA_COST} glow={ui.blood >= NOVA_COST && ui.cds.nova[0] <= 0} cdv={ui.cds.nova} />
        </div>
        {ui.loadout.length > 1 && (
          <div className="wstrip" aria-label="武器槽位">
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
      {ui.stunned && <div className="stunned">受 创</div>}

      {ui.combo >= 3 && (
        <div className="combo" key={ui.combo >= 50 ? 'c3' : ui.combo >= 20 ? 'c2' : 'c1'}>
          <div className="combo-n">×{ui.combo}</div>
          <div className="combo-t">{ui.combo >= 50 ? '血 宴' : ui.combo >= 20 ? '屠 戮' : ui.combo >= 10 ? '狂 噬' : '连 杀'}</div>
          <div className="combo-bar"><div style={{ transform: `scaleX(${Math.max(0, ui.comboT / 3.2)})` }} /></div>
        </div>
      )}

      <Banner ui={ui} />
      {ui.showHelp && ui.wave === 1 && <Help />}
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
      <div className="help-t">操作 <span>[H] 隐藏</span></div>
      <div><b>WASD</b> 移动　<b>鼠标</b> 瞄准</div>
      <div><b>左键</b> 连击（第三段为范围重击）</div>
      <div><b>右键</b> 投掷血矛（贯穿，消耗血）</div>
      <div><b>空格</b> 冲刺闪避　<b>1/2/3 · Tab · 滚轮</b> 切换武器</div>
      <div><b>F</b> 吞噬附近敌人：回血 + 体型成长</div>
      <div><b>Q</b> 血爆（血 ≥ 50，冷却 14s）</div>
      <div>击杀掉落<b>金币</b>，可在血契祭坛抽取新武器</div>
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
    <div className="diff" role="radiogroup" aria-label="难度">
      {(Object.keys(DIFFS) as Difficulty[]).map((d) => (
        <button key={d} role="radio" aria-checked={cur === d} className={`diff-b d-${d} ${cur === d ? 'on' : ''}`}
          onClick={() => { audio.init(); audio.ui(); store.set({ difficulty: d }); try { localStorage.setItem('hemo-diff', d) } catch { /* 无存储 */ } }}>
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
        <div className="title-cn">血 噬</div>
        <div className="title-en">HEMOVORE</div>
        <div className="title-tag">吸干这座城市。每一滴血，都让你更庞大。</div>
        <button className="btn-start" onClick={() => toLevels('real')} autoFocus>开始游戏</button>
        <button className="btn-demo" onClick={() => toLevels('demo')}>
          Demo 模式<span>风格化画面</span>
        </button>
        <div className="title-meta">
          <span>3 张地图</span><span>8 把武器</span><span>每关约 6–10 分钟</span><span>键盘 + 鼠标</span>
        </div>
        <div className="title-keys">
          <div><b>WASD</b> 移动</div><div><b>左键</b> 连击</div><div><b>右键</b> 血矛</div>
          <div><b>空格</b> 冲刺</div><div><b>F</b> 吞噬</div><div><b>Q</b> 血爆</div><div><b>1/2/3</b> 切换武器</div>
        </div>
        {matchMedia('(pointer: coarse)').matches && <div className="title-warn">检测到触屏设备：本作需要键盘与鼠标操作，建议在电脑上游玩。</div>}
      </div>
      <div className="credit">Web Demo · React Three Fiber · 角色 Mixamo · 场景贴图 Poly Haven (CC0) · 程序化音效</div>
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
        <button className="btn-ghost sm" onClick={() => openArsenal('armory')}>武器库</button>
        <button className={`btn-ghost sm ${ui.meta.tickets > 0 ? 'hot' : ''}`} onClick={() => openArsenal('gacha')}>血契祭坛{ui.meta.tickets > 0 && <em>{ui.meta.tickets}</em>}</button>
      </div>
      <div className="lv-head">
        <div className="lv-title">选择关卡{ui.style === 'demo' && <span className="lv-mode">Demo 模式</span>}</div>
        <div className="lv-sub">通关上一关以解锁下一关 · ← → 切换 · Enter 出发 · Esc 返回</div>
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
              <div className="lv-name">{L.name}</div>
              <div className="lv-place">{L.place}</div>
              <div className="lv-desc">{locked ? `通关「${LEVELS[i - 1].name}」后解锁` : L.desc}</div>
              {!locked && <div className="lv-meta"><span>{L.size}</span><span>{L.feature}</span></div>}
              <div className="lv-foot">
                {L.waves.length} 夜 + 首领 · 敌人强度 ×{L.hp.toFixed(1)} · 金币 ×{L.coin}
                {!ui.meta.cleared.includes(i) && <span className="lv-first">首通 +{FIRST_CLEAR_TICKETS[i]} 抽</span>}
              </div>
              {locked && <div className="lv-lock"><IconLock /></div>}
            </button>
          )
        })}
      </div>
      <Diff />
      <div className="lv-loadout">
        出战：{ui.meta.loadout.map((id, i) => <span key={id} style={{ color: W_RARITY_COLOR[WEAPONS[id].rarity] }}>{i + 1}·{WEAPONS[id].name}</span>)}
      </div>
      <div className="lv-actions">
        <button className="btn-ghost" onClick={toTitle}>返回</button>
        <button className="btn-start sm" onClick={() => start(sel)}>出发 · {lv.name}</button>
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
      <div className="up-title">血之馈赠</div>
      <div className="up-sub">选择一项进化（按 1 / 2 / 3）</div>
      <div className="cards">
        {ui.choices.map((c, i) => (
          <button key={c.id} className={`card r-${c.rarity}`} style={{ ['--rc' as string]: RARITY_COLOR[c.rarity], animationDelay: `${i * 80}ms` }} onClick={() => chooseUpgrade(c.id)}>
            <div className="card-icon"><span>{c.icon}</span></div>
            <div className="card-name">{c.name}</div>
            <div className="card-desc">{c.desc}</div>
            <div className="card-foot">{c.rarity === 'epic' ? '史诗' : c.rarity === 'rare' ? '稀有' : '普通'}{(ui.owned[c.id] ?? 0) > 0 && ` · 已有 ${ui.owned[c.id]}`}</div>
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
      <div className="up-title">暂停</div>
      <div className="up-sub">第 {LEVELS[ui.level].id} 关 · {LEVELS[ui.level].name} · {DIFFS[ui.difficulty].name}</div>
      <Wallet meta={ui.meta} />
      <div className="menu">
        <button className="primary" onClick={() => setPhase('playing')} autoFocus>继续 [Esc]</button>
        <div className="pause-arsenal">
          <button onClick={() => openArsenal('armory')}>武器库 · 换装</button>
          <button className={ui.meta.tickets > 0 ? 'hot' : ''} onClick={() => openArsenal('gacha')}>
            血契祭坛{ui.meta.tickets > 0 && <em>{ui.meta.tickets}</em>}
          </button>
        </div>
        <button onClick={() => start()}>重新开始本关</button>
        <button onClick={() => toLevels()}>选择关卡</button>
        <button onClick={toTitle}>返回标题</button>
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
  const nextLv = win && ui.level + 1 < LEVELS.length && ui.level + 1 <= ui.unlocked ? LEVELS[ui.level + 1] : null
  return (
    <div className={`modal end ${win ? 'win' : 'lose'}`}>
      <div className="end-title">{win ? (ui.level + 1 < LEVELS.length ? '此地已被吞噬' : '城市已被吞噬') : '你被净化了'}</div>
      <div className="end-sub">{win ? (ui.level + 1 < LEVELS.length ? '血噬者的饥饿蔓延向下一片街区。' : '血噬者在黎明前成为了这座城市唯一的王。') : '血液干涸……但饥饿永不消散。'}</div>
      <div className="loot">
        <span><IconCoin /> 本局金币 <b>+{ui.runCoins}</b></span>
        {ui.runTickets > 0 && <span className="loot-t">首次通关 · 抽卡次数 <b>+{ui.runTickets}</b></span>}
        <span className="loot-w">持有 <IconCoin /> {ui.meta.coins} · 抽卡次数 {ui.meta.tickets}</span>
      </div>
      {ui.justUnlocked >= 0 && <div className="unlock-note">新关卡已解锁：第 {LEVELS[ui.justUnlocked].id} 关 · {LEVELS[ui.justUnlocked].name}</div>}
      <div className="stats">
        <div><span>用时</span><b>{fmt(s.time)}</b></div>
        <div><span>击杀</span><b>{s.kills}</b></div>
        <div><span>吞噬</span><b>{s.devours}</b></div>
        <div><span>最高连杀</span><b>{s.maxCombo}</b></div>
        <div><span>最大体型</span><b>×{s.maxMass.toFixed(2)}</b></div>
        <div><span>总伤害</span><b>{Math.round(s.damage)}</b></div>
      </div>
      <div className="score">{LEVELS[ui.level].name} · {DIFFS[ui.difficulty].name} · 评分 <b>{score}</b> <em className="grade">{grade}</em></div>
      <div className="menu">
        {nextLv && <button className="primary" onClick={() => start(ui.level + 1)} autoFocus>下一关 · {nextLv.name}</button>}
        <button className={nextLv ? '' : 'primary'} onClick={() => start()}>{win ? '再玩一次' : '再来一局'}</button>
        <button onClick={() => toLevels()}>选择关卡</button>
        <button onClick={() => { audio.stopMusic(); openArsenal(ui.meta.tickets > 0 ? 'gacha' : 'armory') }}>{ui.meta.tickets > 0 ? `血契祭坛 · ${ui.meta.tickets} 次可抽` : '武器库'}</button>
        <button onClick={toTitle}>返回标题</button>
      </div>
    </div>
  )
}

function gradeOf(score: number, time: number) {
  const v = score + Math.max(0, 600 - time) * 4
  return v > 7000 ? 'S' : v > 5200 ? 'A' : v > 3800 ? 'B' : 'C'
}
