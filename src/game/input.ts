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
    if (e.repeat) { e.preventDefault(); return }
    input.keys.add(e.code)
    input.pressed.add(e.code)
    if (['Space', 'Tab', 'KeyQ', 'KeyF', 'KeyE'].includes(e.code)) e.preventDefault()
  })
  window.addEventListener('keyup', (e) => input.keys.delete(e.code))
  window.addEventListener('blur', () => { input.keys.clear(); input.lmb = input.rmb = false })
  // 手指由 ui/TouchControls 处理，这里只管鼠标，否则松开摇杆会被当成松开左键
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return
    const r = el.getBoundingClientRect()
    input.ndcX = ((e.clientX - r.left) / r.width) * 2 - 1
    input.ndcY = -((e.clientY - r.top) / r.height) * 2 + 1
    input.hasMouse = true
  })
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return
    if (e.button === 0) { input.lmb = true; input.lmbPressed = true }
    if (e.button === 2) { input.rmb = true; input.rmbPressed = true }
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return
    if (e.button === 0) input.lmb = false
    if (e.button === 2) input.rmb = false
  })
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
