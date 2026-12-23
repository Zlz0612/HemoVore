// 修仙版独有的样式和书法字体。只被 xianxia.ts 动态导入，原版不会下载。
import '@fontsource/ma-shan-zheng/index.css'
import './xianxia.css'
import { THEME } from './index'

const face = '400 48px "Ma Shan Zheng"'
const { ui, levels, world, stages, enemies } = THEME
const later = [
  ui.levels.title, ui.levels.closed, ui.upgrade.title, ui.pause.title, ui.arsenal.armory, ui.arsenal.gacha, ui.end.win.title, ui.end.lose.title,
  ...levels.flatMap((l) => [l.name, l.boss.name, ...l.waves.map((w) => w.title)]),
  world.poiseBreak.title, world.enrage.title(''), world.execute.title, world.victory.title, world.waveClear,
  ...stages.map((s) => world.evolve(s.name)), ...Object.values(enemies),
].join('')

/** 只等标题两个字（最多 1.5 秒）；其余大字在后台先下载好，横幅弹出时就不会换字体 */
export const ready = Promise.race([
  document.fonts.load(face, ui.title.name).catch(() => []),
  new Promise((r) => setTimeout(r, 1500)),
]).then(() => { void document.fonts.load(face, later).catch(() => []) })
