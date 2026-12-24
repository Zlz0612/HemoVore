// 触屏操作：左半屏浮动摇杆，右下角一圈技能按钮。只往 input 里写按键状态，玩法代码不区分键鼠和触屏
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { store, type UIState } from '../game/store'
import { setPhase } from '../game/world'
import { input } from '../game/input'
import { NOVA_COST, SPEAR_COST } from '../game/config'
import { WEAPONS, W_RARITY_COLOR } from '../game/weapons'
import { THEME } from '../theme'
import { TOUCH_TEXT } from '../theme/touch'

const H = THEME.ui.hud
const STICK_R = 52, DEAD = 7, AIM_DEAD = 26

export const IconPause = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
)

function release() {
  input.moveX = input.moveZ = input.aimX = input.aimZ = 0
  input.lmb = input.rmb = false
}

function Stick() {
  const base = useRef<HTMLDivElement>(null!), knob = useRef<HTMLDivElement>(null!)
  const st = useRef({ id: -1, x: 0, y: 0 })
  const down = (e: PE<HTMLDivElement>) => {
    if (st.current.id !== -1) return
    e.currentTarget.setPointerCapture(e.pointerId)
    st.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    const r = e.currentTarget.getBoundingClientRect()
    base.current.style.left = `${e.clientX - r.left}px`
    base.current.style.top = `${e.clientY - r.top}px`
    base.current.classList.add('on')
  }
  const move = (e: PE) => {
    const s = st.current
    if (e.pointerId !== s.id) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y, l = Math.hypot(dx, dy)
    const k = l > STICK_R ? STICK_R / l : 1
    knob.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`
    const live = l > DEAD
    input.moveX = live ? (dx * k) / STICK_R : 0
    input.moveZ = live ? (dy * k) / STICK_R : 0
  }
  const up = (e: PE) => {
    if (e.pointerId !== st.current.id) return
    st.current.id = -1
    input.moveX = input.moveZ = 0
    knob.current.style.transform = ''
    base.current.style.left = base.current.style.top = ''
    base.current.classList.remove('on')
  }
  return (
    <div className="t-zone" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
      <div className="t-stick" ref={base}><div className="t-knob" ref={knob} /></div>
    </div>
  )
}

interface BtnProps {
  cls: string; name: string; icon?: string; color?: string
  ready?: boolean; cdv?: [number, number]
  /** 能量 [现有, 需要]：不够时在按键上显示 */
  charge?: [number, number]
  onDown: () => void; onUp?: () => void
  onDrag?: (dx: number, dy: number) => void
}
function Btn({ cls, name, icon, color, ready = true, cdv, charge, onDown, onUp, onDrag }: BtnProps) {
  const st = useRef({ id: -1, x: 0, y: 0 })
  const [held, setHeld] = useState(false)
  const left = cdv ? cdv[0] : 0
  const lack = charge && charge[0] < charge[1] && left <= 0
  const up = (e: PE) => {
    if (e.pointerId !== st.current.id) return
    st.current.id = -1; setHeld(false); onUp?.()
  }
  return (
    <div role="button" aria-label={name} className={`t-btn ${cls} ${held ? 'held' : ''} ${ready && left <= 0 ? '' : 'off'}`} style={color ? { ['--rc']: color } as CSSProperties : undefined}
      onPointerDown={(e) => {
        // 总是以最新的手指为准：系统手势可能吞掉上一次的抬起事件，不能让按键从此失灵
        st.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        setHeld(true); onDown()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 抓不住也不影响点击 */ }
      }}
      onPointerMove={(e) => { if (e.pointerId === st.current.id) onDrag?.(e.clientX - st.current.x, e.clientY - st.current.y) }}
      onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
      {left > 0 && cdv && <div className="t-cd" style={{ ['--cd']: `${(left / cdv[1]) * 360}deg` } as CSSProperties} />}
      {lack && <div className="t-charge" style={{ transform: `scaleY(${charge[0] / charge[1]})` }} />}
      {icon && <b>{icon}</b>}
      <span>{name}</span>
      {lack && <small>{Math.floor(charge[0])}/{charge[1]}</small>}
      {left > 0.95 && <i>{Math.ceil(left)}</i>}
    </div>
  )
}

const press = (code: string) => () => { input.pressed.add(code) }

export function TouchControls({ ui }: { ui: UIState }) {
  const root = useRef<HTMLDivElement>(null!)
  useEffect(() => {
    // iOS 长按、双击会弹出放大镜或缩放页面，只有拦掉 touchstart 才压得住
    const el = root.current, stop = (e: TouchEvent) => e.preventDefault()
    el.addEventListener('touchstart', stop, { passive: false })
    el.addEventListener('touchmove', stop, { passive: false })
    return () => { el.removeEventListener('touchstart', stop); el.removeEventListener('touchmove', stop); release() }
  }, [])
  const w = WEAPONS[ui.weapon]
  return (
    <div className="touch" ref={root}>
      <Stick />
      <Btn cls="t-atk" name={TOUCH_TEXT.attack} icon={w.icon}
        onDown={() => { input.lmb = true; input.lmbPressed = true }}
        onDrag={(dx, dy) => { const on = Math.hypot(dx, dy) > AIM_DEAD; input.aimX = on ? dx : 0; input.aimZ = on ? dy : 0 }}
        onUp={() => { input.lmb = false; input.aimX = input.aimZ = 0 }} />
      <Btn cls="t-dash" name={H.dash} cdv={ui.cds.dash} onDown={press('Space')} />
      <Btn cls="t-spear" name={H.spear} cdv={ui.cds.spear} ready={ui.blood >= SPEAR_COST}
        onDown={() => { input.rmb = true; input.rmbPressed = true }} onUp={() => { input.rmb = false }} />
      <Btn cls="t-devour" name={H.devour} cdv={ui.cds.devour} onDown={press('KeyF')} />
      <Btn cls="t-nova" name={H.nova} cdv={ui.cds.nova} ready={ui.blood >= NOVA_COST} charge={[ui.blood, NOVA_COST]} onDown={press('KeyQ')} />
      {ui.loadout.length > 1 && <Btn cls="t-weapon" name={TOUCH_TEXT.weapon} color={W_RARITY_COLOR[w.rarity]} icon={`${ui.loadout.indexOf(ui.weapon) + 1}/${ui.loadout.length}`} onDown={press('Tab')} />}
    </div>
  )
}

/** 竖屏时盖住画面提示转屏；转到竖屏或切到后台时自动暂停 */
export function RotateGate() {
  const [portrait, setPortrait] = useState(() => matchMedia('(orientation: portrait)').matches)
  useEffect(() => {
    const mq = matchMedia('(orientation: portrait)')
    const pause = () => { if (store.get().phase === 'playing') setPhase('paused') }
    const turn = () => { setPortrait(mq.matches); if (mq.matches) pause() }
    const hide = () => { if (document.hidden) pause() }
    // 双指缩放：iOS 不理会 user-scalable=no
    const pinch = (e: Event) => e.preventDefault()
    mq.addEventListener('change', turn)
    document.addEventListener('visibilitychange', hide)
    document.addEventListener('gesturestart', pinch)
    return () => { mq.removeEventListener('change', turn); document.removeEventListener('visibilitychange', hide); document.removeEventListener('gesturestart', pinch) }
  }, [])
  if (!portrait) return null
  return (
    <div className="rotate">
      <svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><rect x="20" y="8" width="24" height="48" rx="4" /><path d="M29 50h6" /></svg>
      <b>{TOUCH_TEXT.rotate}</b>
      <span>{TOUCH_TEXT.rotateSub}</span>
    </div>
  )
}
