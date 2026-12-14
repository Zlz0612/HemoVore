import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { store, type UIState } from '../game/store'
import { chooseUpgrade, newGame, setPhase } from '../game/world'
import { audio } from '../game/audio'
import { DIFFS, EVOLVE, NOVA_COST, RARITY_COLOR, SPEAR_COST, type Difficulty } from '../game/config'

const useUI = () => useSyncExternalStore(store.subscribe, store.get)

export function UI() {
  const ui = useUI()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        const ph = store.get().phase
        if (ph === 'playing') setPhase('paused')
        else if (ph === 'paused') setPhase('playing')
      }
      if (e.code === 'KeyM') toggleMute()
      if (e.code === 'KeyH') store.set({ showHelp: !store.get().showHelp })
      if (e.code === 'Enter' && store.get().phase === 'title') start()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      {ui.phase !== 'title' && <HUD ui={ui} />}
      <Vignettes ui={ui} />
      {ui.phase === 'title' && <Title />}
      {ui.phase === 'upgrade' && <Upgrade ui={ui} />}
      {ui.phase === 'paused' && <Pause />}
      {(ui.phase === 'dead' || ui.phase === 'victory') && <EndScreen ui={ui} />}
      <Corner ui={ui} />
    </>
  )
}

function start() {
  audio.init()
  audio.ui()
  newGame()
}
function toggleMute() {
  const m = !store.get().muted
  audio.setMuted(m)
  store.set({ muted: m })
}

function Corner({ ui }: { ui: UIState }) {
  return (
    <div className="corner">
      <button onClick={toggleMute} title="静音 [M]">{ui.muted ? '🔇' : '🔊'}</button>
      <button onClick={() => store.set({ quality: ui.quality === 'high' ? 'low' : 'high' })} title="画质（性能不足时会自动降级）">
        {ui.quality === 'high' ? '高画质' : '流畅'}
      </button>
    </div>
  )
}

function Bar({ value, max, cls, marks }: { value: number; max: number; cls: string; marks?: number[] }) {
  const r = Math.max(0, Math.min(1, value / max))
  return (
    <div className={`bar ${cls}`}>
      <div className="bar-lag" style={{ transform: `scaleX(${r})` }} />
      <div className="bar-fill" style={{ transform: `scaleX(${r})` }} />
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
  return (
    <div className="hud">
      <div className="hud-tl">
        <div className="logo-sm">血噬 <span>HEMOVORE</span></div>
        <div className="wave">
          {ui.boss ? '终夜 · 净化者' : `第 ${ui.wave} / ${ui.waveTotal - 1} 夜`}
          {!ui.boss && ui.wave > 0 && <span className="left">剩余 {ui.killsLeft}</span>}
        </div>
        <div className="kills">屠戮 {ui.kills}</div>
      </div>

      {ui.boss && (
        <div className="boss">
          <div className="boss-name">{ui.boss.name}{ui.boss.phase === 2 && <em> · 狂暴</em>}{ui.boss.stunned && <b> 破防</b>}</div>
          <Bar value={ui.boss.hp} max={ui.boss.maxHp} cls="boss-hp" marks={[ui.boss.maxHp * 0.5]} />
          <div className="poise"><div style={{ transform: `scaleX(${ui.boss.poise})` }} /></div>
        </div>
      )}

      <div className="hud-bl">
        <div className="stage">
          <span className="stage-name">{stageName}</span>
          <span className="mass">体型 ×{ui.mass.toFixed(2)}</span>
        </div>
        <div className="evo"><div style={{ transform: `scaleX(${Math.min(1, evoProg)})` }} /></div>
        <div className="row"><label>生命</label><Bar value={ui.hp} max={ui.maxHp} cls="hp" /><span className="num">{Math.ceil(ui.hp)}</span></div>
        <div className="row"><label>血</label><Bar value={ui.blood} max={100} cls="blood" marks={[NOVA_COST]} /><span className="num">{Math.floor(ui.blood)}</span></div>
      </div>

      <div className="skills">
        <Skill k="左键" name={ui.form === 'claw' ? '血爪' : '血刃'} sub="三段连击" active />
        <Skill k="右键" name="血矛" sub={`耗血 ${SPEAR_COST}`} ready={ui.blood >= SPEAR_COST} cdv={ui.cds.spear} />
        <Skill k="空格" name="冲刺" sub="无敌帧" cdv={ui.cds.dash} />
        <Skill k="F" name="吞噬" sub="回血·成长" cdv={ui.cds.devour} />
        <Skill k="Q" name="血爆" sub={`耗血 ${NOVA_COST}`} ready={ui.blood >= NOVA_COST} glow={ui.blood >= NOVA_COST && ui.cds.nova[0] <= 0} cdv={ui.cds.nova} />
        <Skill k="Tab" name="切换" sub={ui.form === 'claw' ? '→ 血刃' : '→ 血爪'} />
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
      {cd < 1 && <div className="skill-cd" style={{ transform: `scaleY(${1 - cd})` }} />}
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
      <div><b>空格</b> 冲刺闪避　<b>Tab / 滚轮</b> 血爪 ⇄ 血刃</div>
      <div><b>F</b> 吞噬附近敌人：回血 + 体型成长</div>
      <div><b>Q</b> 血爆（血 ≥ 50，冷却 14s）</div>
      <div>击杀后自动<b>吸干血液</b>；受伤会掉血并<b>硬直</b>——注意红色预警</div>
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
    <div className="diff">
      {(Object.keys(DIFFS) as Difficulty[]).map((d) => (
        <button key={d} className={`diff-b d-${d} ${cur === d ? 'on' : ''}`} onClick={() => { audio.init(); audio.ui(); store.set({ difficulty: d }); try { localStorage.setItem('hemo-diff', d) } catch { /* 无存储 */ } }}>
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
        <div className="title-en">H E M O V O R E</div>
        <div className="title-tag">吸干这座城市。每一滴血，都让你更庞大。</div>
        <Diff />
        <button className="btn-start" onClick={start}>开始狩猎</button>
        <div className="title-meta">
          <span>约 6–9 分钟</span><span>4 夜 + 最终首领</span><span>键盘 + 鼠标</span>
        </div>
        <div className="title-keys">
          <div><b>WASD</b> 移动</div><div><b>左键</b> 连击</div><div><b>右键</b> 血矛</div>
          <div><b>空格</b> 冲刺</div><div><b>F</b> 吞噬</div><div><b>Q</b> 血爆</div><div><b>Tab</b> 切换血刃</div>
        </div>
        {matchMedia('(pointer: coarse)').matches && <div className="title-warn">检测到触屏设备：本作需要键盘与鼠标操作，建议在电脑上游玩。</div>}
      </div>
      <div className="credit">Web Demo · React Three Fiber · 全程序化美术与音效</div>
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

function Pause() {
  return (
    <div className="modal pause">
      <div className="up-title">暂停</div>
      <div className="menu">
        <button onClick={() => setPhase('playing')}>继续 [Esc]</button>
        <button onClick={start}>重新开始</button>
        <button onClick={() => { audio.stopMusic(); setPhase('title') }}>返回标题</button>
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
  const score = Math.round((s.kills * 10 + s.devours * 40 + s.maxCombo * 15 + Math.round(s.maxMass * 300) + (win ? 2000 : 0)) * DIFFS[ui.difficulty].score)
  const grade = win ? gradeOf(score, s.time) : score > 2200 ? 'B' : 'C'
  return (
    <div className={`modal end ${win ? 'win' : 'lose'}`}>
      <div className="end-title">{win ? '城市已被吞噬' : '你被净化了'}</div>
      <div className="end-sub">{win ? '血噬者在黎明前成为了这座城市唯一的王。' : '血液干涸……但饥饿永不消散。'}</div>
      <div className="stats">
        <div><span>用时</span><b>{fmt(s.time)}</b></div>
        <div><span>击杀</span><b>{s.kills}</b></div>
        <div><span>吞噬</span><b>{s.devours}</b></div>
        <div><span>最高连杀</span><b>{s.maxCombo}</b></div>
        <div><span>最大体型</span><b>×{s.maxMass.toFixed(2)}</b></div>
        <div><span>总伤害</span><b>{Math.round(s.damage)}</b></div>
      </div>
      <div className="score">{DIFFS[ui.difficulty].name}难度 · 评分 <b>{score}</b> <em className="grade">{grade}</em></div>
      <div className="menu">
        <button onClick={start}>再来一局</button>
        <button onClick={() => setPhase('title')}>返回标题</button>
      </div>
    </div>
  )
}

function gradeOf(score: number, time: number) {
  const v = score + Math.max(0, 600 - time) * 4
  return v > 7000 ? 'S' : v > 5200 ? 'A' : v > 3800 ? 'B' : 'C'
}

