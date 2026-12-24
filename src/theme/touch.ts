// 触屏版的文字：各主题共用。键盘按键的提示在触屏上没有意义，这里统一去掉，主题文件不用各写两份
import type { Theme } from './types'

export const TOUCH_TEXT = {
  attack: '攻击',
  weapon: '切换',
  pause: '暂停',
  rotate: '请把手机横过来',
  rotateSub: '转不动的话，先在控制中心关掉「竖排方向锁定」',
  hint: '想要全屏：在 Safari 里点「分享」→「添加到主屏幕」，再从桌面图标打开',
}

/** 去掉「[Esc]」「按 F 」这类按键提示 */
const plain = (s: string) => s.replace(/\s*\[(Esc|M|F|H)\]/g, '').replace(/按 F /g, '').replace(/（按 1 \/ 2 \/ 3）/, '')
/** 「说明 · 按键 · 按键」只留前面的说明 */
const lead = (s: string) => s.split(' · ')[0]

export function touchify(t: Theme): Theme {
  const { ui, world } = t
  return {
    ...t,
    world: {
      ...world,
      execute: { title: world.execute.title, sub: plain(world.execute.sub) },
      executePrompt: plain(world.executePrompt),
      devourElite: (enemy) => plain(world.devourElite(enemy)),
    },
    ui: {
      ...ui,
      overlay: { ...ui.overlay, devourable: plain(ui.overlay.devourable) },
      title: {
        ...ui.title,
        meta: ui.title.meta.map((m) => (m === '键盘 + 鼠标' ? '触屏' : m)),
        keys: ['**左半屏** 拖动移动', `**${TOUCH_TEXT.attack}** 按住连击，自动瞄准`, '**拖动攻击键** 指定方向'],
      },
      levels: { ...ui.levels, sub: lead(ui.levels.sub) },
      upgrade: { ...ui.upgrade, sub: plain(ui.upgrade.sub) },
      pause: { ...ui.pause, resume: plain(ui.pause.resume) },
      arsenal: { ...ui.arsenal, back: plain(ui.arsenal.back), slotsTip: lead(ui.arsenal.slotsTip) },
    },
  }
}
