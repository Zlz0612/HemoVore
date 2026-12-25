// 键鼠输入：每帧边沿检测（pressed）在 endFrame 时清空
export const input = {
  keys: new Set<string>(),
  pressed: new Set<string>(),
  ndcX: 0, ndcY: 0,
  lmb: false, rmb: false,
  lmbPressed: false, rmbPressed: false,
  hasMouse: false,
  /** 触屏：摇杆方向（长度 0–1）、拖动攻击键指定的瞄准方向；x 向右，z 向屏幕下方 */
  moveX: 0, moveZ: 0,
  aimX: 0, aimZ: 0,
}

let bound = false
export function bindInput(el: HTMLElement) {
  if (bound) return
  bound = true
  window.addEventListener('keydown', (e) => {
    // 切出窗口会清空按键；回来时键还按着，只会收到 repeat，要把它补回来
    if (e.repeat) { input.keys.add(e.code); e.preventDefault(); return }
    input.keys.add(e.code)
    input.pressed.add(e.code)
    if (['Space', 'Tab', 'KeyQ', 'KeyF', 'KeyE'].includes(e.code)) e.preventDefault()
  })
  window.addEventListener('keyup', (e) => input.keys.delete(e.code))
  window.addEventListener('blur', () => { input.keys.clear(); input.lmb = input.rmb = false; held = 0 })
  // 按住一个鼠标键时再按、再松另一个，浏览器只发 pointermove，不发 pointerdown / pointerup。
  // 所以每个事件都对照 buttons：1 = 左键，2 = 右键
  let held = 0
  const sync = (e: PointerEvent, canPress: boolean) => {
    const now = e.buttons & 3, pressed = canPress ? now & ~held : 0, released = held & ~now
    if (pressed & 1) { input.lmb = true; input.lmbPressed = true }
    if (pressed & 2) { input.rmb = true; input.rmbPressed = true }
    if (released & 1) input.lmb = false
    if (released & 2) input.rmb = false
    held = (held | pressed) & ~released
  }
  // 手指由 ui/TouchControls 处理，这里只管鼠标，否则松开摇杆会被当成松开左键
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return
    const r = el.getBoundingClientRect()
    input.ndcX = ((e.clientX - r.left) / r.width) * 2 - 1
    input.ndcY = -((e.clientY - r.top) / r.height) * 2 + 1
    input.hasMouse = true
    sync(e, true)
  })
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return
    sync(e, true)
  })
  for (const type of ['pointerup', 'pointercancel', 'pointermove'] as const) window.addEventListener(type, (e) => { if (e.pointerType !== 'touch') sync(e, false) })
  el.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('wheel', (e) => { if (e.deltaY !== 0) input.pressed.add('Wheel') }, { passive: true })
}

export const down = (...codes: string[]) => codes.some((c) => input.keys.has(c))
export const hit = (...codes: string[]) => codes.some((c) => input.pressed.has(c))

export function endFrame() {
  input.pressed.clear()
  input.lmbPressed = false
  input.rmbPressed = false
}
