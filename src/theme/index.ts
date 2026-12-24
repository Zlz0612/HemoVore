// 当前主题。页面加载时由网址参数 ?theme= 决定，之后不变；切换主题 = 带参数刷新页面，
// 所以 config.ts、weapons.ts 里的模块级常量可以直接引用 THEME。
// 新增主题：写一个主题文件，在 types.ts 的 ThemeId 和下面的 THEMES 里各登记一处。
import { hemo } from './hemo'
import { TOUCH } from '../device'
import { touchify } from './touch'
import type { Theme, ThemeId } from './types'
import { xianxia } from './xianxia'

const THEMES: Record<ThemeId, Theme> = { hemo, xianxia }

function pick(): Theme {
  // __HEMO_THEME__：没有网址的环境（scripts/check-theme.mjs）用它指定主题
  const id = (globalThis as { __HEMO_THEME__?: string }).__HEMO_THEME__
    ?? (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('theme'))
  return Object.values(THEMES).find((t) => t.id === id) ?? hemo
}

export const THEME: Theme = TOUCH ? touchify(pick()) : pick()
/** 只有一种画面的主题从标题页起就走风格化渲染，不加载写实模型 */
export const TITLE_STYLE: 'real' | 'demo' = THEME.ui.title.demo ? 'real' : 'demo'

/** 把标签页标题、图标和 CSS 用到的文字换成当前主题的 */
export function applyTheme() {
  const root = document.documentElement
  root.dataset.theme = THEME.id
  if (TOUCH) root.dataset.touch = ''
  root.style.setProperty('--txt-devourable', JSON.stringify(THEME.ui.overlay.devourable))
  root.style.setProperty('--txt-stunned', JSON.stringify(THEME.ui.overlay.stunned))
  document.title = THEME.page.title
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME.page.color)
  document.querySelector('meta[name="claude:search"]')?.setAttribute('content', THEME.page.search)
  document.querySelector('link[rel="icon"]')?.setAttribute('href', 'data:image/svg+xml,' + encodeURIComponent(THEME.page.icon))
}

/** 切换主题：保留其他网址参数，刷新页面 */
export function switchTheme() {
  const url = new URL(location.href)
  if (THEME.switchTo.id === 'hemo') url.searchParams.delete('theme')
  else url.searchParams.set('theme', THEME.switchTo.id)
  location.href = url.href
}
