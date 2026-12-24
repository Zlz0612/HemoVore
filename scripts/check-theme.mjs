// 检查换主题有没有动到玩法，以及文案有没有漏换。运行：npm run check:theme
//   1. 两个主题分别加载 config / weapons / arena / meta，逐项比较，只有白名单里的文字、颜色、氛围可以不同
//      修仙版只开放第一关；src/game 里只能按固定的几项取主题，不能按主题写分支
//   2. 描述和提示里的数字必须和原版一致（换皮不能改效果）
//   3. 修仙文案里没有都市、血族的词
//   4. 源码里没有绕过主题的写死中文
//   5. 存档键前缀正确，两个主题互不影响；index.html 和原版主题一致
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const fail = (kind, msg) => errors.push(`[${kind}] ${msg}`)

// ───────── 加载 ─────────
async function load(theme) {
  const saved = {}, read = new Set()
  globalThis.__HEMO_THEME__ = theme
  globalThis.localStorage = { getItem: (k) => { read.add(k); return saved[k] ?? null }, setItem: (k, v) => { saved[k] = v } }
  // 用单独的缓存目录，否则会冲掉 npm run dev 的依赖缓存
  const server = await createServer({ root, cacheDir: path.join(root, 'node_modules/.vite-check'), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
  try {
    const mods = {}
    for (const f of ['config', 'weapons', 'arena', 'meta']) mods[f] = { ...(await server.ssrLoadModule(`/src/game/${f}.ts`)) }
    const { THEME } = await server.ssrLoadModule('/src/theme/index.ts')
    const { saveDiff } = await server.ssrLoadModule('/src/game/store.ts')
    if (THEME.id !== theme) fail('加载', `要求主题 ${theme}，实际加载了 ${THEME.id}`)
    mods.config.saveUnlocked(1)
    mods.meta.saveMeta(mods.meta.loadMeta())
    saveDiff('hard')
    return { mods, theme: THEME, keys: Object.keys(saved).sort(), read: [...read] }
  } finally { await server.close() }
}
const hemo = await load('hemo')
const xian = await load('xianxia')

// ───────── 1. 逐项比较 ─────────
const LEVEL = String.raw`(name|place|desc|size|feature|closed|waves\.\d+\.(title|sub)|boss\.(name|sub)|atmos\.(bg|fog|fogD|sky|ground|key|rim|light\.(sky|key|rim|ambient))|arena\.name)`
const WEAPON = String.raw`(name|style|desc|icon|color\.\d)`
const ALLOW = [
  String.raw`config\.ENEMIES\.\w+\.(name|body\.\d|accent\.\d)`,
  String.raw`config\.WAVES\.\d+\.(title|sub)`,
  String.raw`config\.LEVELS\.\d+\.${LEVEL}`,
  String.raw`config\.LAST_LEVEL`, // 修仙版只开放第一关
  String.raw`config\.DIFFS\.\w+\.(name|desc)`,
  String.raw`config\.EVOLVE\.\d+\.(name|sub)`,
  String.raw`config\.UPGRADES\.\d+\.(name|desc|icon)`,
  String.raw`config\.RARITY_COLOR\.\w+`,
  String.raw`weapons\.WEAPONS\.\w+\.${WEAPON}`,
  String.raw`weapons\.WEAPON_LIST\.\d+\.${WEAPON}`,
  String.raw`weapons\.(RARITY_NAME|W_RARITY_COLOR)\.\w+`,
  String.raw`arena\.(ARENAS\.\d+|ARENA)\.name`,
].map((r) => new RegExp(`^${r}$`))

let compared = 0, themed = 0
function diff(a, b, at) {
  if (typeof a === 'function' && typeof b === 'function') { a = a.toString(); b = b.toString() }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) return fail('玩法', `${at} 类型不同`)
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`)
    return
  }
  compared++
  if (Object.is(a, b)) return
  // 允许换的字段也只能换内容，不能换类型（漏写会变成 undefined）
  if (typeof a === typeof b && ALLOW.some((r) => r.test(at))) { themed++; return }
  fail('玩法', `${at}：原版 ${JSON.stringify(a)}，修仙版 ${JSON.stringify(b)}`)
}
for (const f of Object.keys(hemo.mods)) diff(hemo.mods[f], xian.mods[f], f)

// 上面放行了 closed 和 LAST_LEVEL，这里单独断言开放范围
const opened = (t) => t.mods.config.LEVELS.map((l) => !l.closed).join() + '/' + t.mods.config.LAST_LEVEL
if (opened(hemo) !== 'true,true,true/2') fail('关卡', `原版应开放全部三关，实际 ${opened(hemo)}`)
if (opened(xian) !== 'true,false,false/0') fail('关卡', `修仙版应只开放第一关，实际 ${opened(xian)}`)

// 玩法代码在 world.ts 里，函数内部的写法逐项比较也看不出来，所以限制 src/game 只能用这几种固定写法取主题
const KEY_USE = String.raw`storage \+ '(?:diff|meta|unlocked)'`
const TAKES = { 'world.ts': String.raw`(?:world|colors\.fx)`, 'store.ts': KEY_USE, 'meta.ts': KEY_USE, 'arena.ts': String.raw`levels\[\d\]\.place`, 'weapons.ts': '(?:weapons|colors|weaponRarity)', 'config.ts': `(?:colors|enemies|levels|atmos|diffs|stages|upgrades|${KEY_USE})` }
for (const f of fs.readdirSync(path.join(root, 'src/game'))) {
  const s = stripComments(fs.readFileSync(path.join(root, 'src/game', f), 'utf8'))
  for (const [all, names, from] of s.matchAll(/import\s+([^'"]*?)\s+from\s+['"]([^'"]*theme[^'"]*)['"]/g)) {
    const got = names.replace(/[{}\s]/g, '').split(',').filter(Boolean).join()
    if (from !== '../theme' || !(got === 'THEME' || (f === 'store.ts' && got === 'THEME,TITLE_STYLE'))) fail('玩法', `src/game/${f} 只能从 ../theme 引入 THEME：${all.replace(/\s+/g, ' ')}`)
  }
  const rest = s.replace(/import\s+[^'"]*?\s+from\s+['"][^'"]*['"]/g, (m) => m.replace(/[^\n]/g, ' ')).replace(new RegExp(`\\bTHEME\\.${TAKES[f] ?? 'x^'}(?!\\w)`, 'g'), (m) => ' '.repeat(m.length))
  const lines = s.split('\n')
  rest.split('\n').forEach((l, i) => {
    if (/\bTHEME\b|__HEMO_THEME__|\bdataset\b|\blocation\b|\bstyle\s*[!=]==?|xianxia/.test(l)) fail('玩法', `src/game/${f}:${i + 1} 不能按主题改玩法：${lines[i].trim().slice(0, 100)}`)
  })
}

// ───────── 2. 描述里的数字 ─────────
const digits = (s) => (s.match(/\d+(\.\d+)?/g) ?? []).sort().join(' ')
for (const group of ['upgrades', 'weapons']) {
  for (const [id, t] of Object.entries(hemo.theme[group])) {
    const x = xian.theme[group][id]
    if (digits(t.desc) !== digits(x.desc)) fail('数字', `${group}.${id}：原版「${t.desc}」，修仙版「${x.desc}」`)
  }
}

// 提示语里的数字
const said = (t) => Object.fromEntries(collect({ world: t.world, help: t.ui.help.rows, dup: t.ui.gacha.dup, pity: t.ui.gacha.pity, discount: t.ui.gacha.discount, waves: t.levels[0].waves }, 'text', []))
const hs = said(hemo.theme), xs = said(xian.theme)
for (const at of new Set([...Object.keys(hs), ...Object.keys(xs)])) {
  if (digits(hs[at] ?? '') !== digits(xs[at] ?? '')) fail('数字', `${at}：原版「${hs[at]}」，修仙版「${xs[at]}」`)
}

// 模板函数用互不相同的参数调用，数字的先后也要一致（防止「第 4 / 2 劫」这种参数写反）
const inOrder = (s) => (s.match(/\d+(\.\d+)?/g) ?? []).join(' ')
const fns = (v, at, out) => { if (typeof v === 'function') out[at] = String(v(2, 3, 4)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) fns(x, `${at}.${k}`, out); return out }
const hf = fns({ world: hemo.theme.world, ui: hemo.theme.ui }, 'text', {}), xf = fns({ world: xian.theme.world, ui: xian.theme.ui }, 'text', {})
for (const at of Object.keys(hf)) if (inOrder(hf[at]) !== inOrder(xf[at] ?? '')) fail('数字', `${at}：原版「${hf[at]}」，修仙版「${xf[at]}」`)

// ───────── 3. 残留词 ─────────
const BANNED = ['血噬', '血矛', '血爆', '血爪', '净化', '城市', '枪手', '自爆', '猎杀', '处刑', '治安', '封锁', '街', '广场', '子弹', '榴弹', '炮击', '血肉', '獠牙', '流血', '吸血', '回血',
  '吞噬', '屠戮', '血宴', '狂噬', '体型', '生命', '金币', '武器', '抽卡', '血契', '馈赠', '精炼', '处决', '冲刺', '进化', '夜', 'HEMOVORE', 'PURIFIER', 'Mixamo', 'Poly Haven', 'Demo 模式']
function collect(v, at, out) {
  if (typeof v === 'string') out.push([at, v])
  // 模板函数：用几组参数调用，按数量分支的文字也能查到
  else if (typeof v === 'function') for (const n of [0, 1, 2, 10, 99]) out.push([at, String(v(n, n, n))])
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(x, `${at}.${k}`, out)
  return out
}
const { render: _r, load: _l, sound: _s, ...texts } = xian.theme
const strings = collect(texts, 'theme', [])
for (const [at, s] of strings) {
  const t = s.replace(/\s+/g, '') // 「血 噬」这类带空格的也要查出来
  for (const w of BANNED) if (t.includes(w.replace(/\s+/g, ''))) fail('残留词', `${at} 含「${w}」：${s}`)
  if (/(?<!气)血/.test(t)) fail('残留词', `${at} 含「血」（只允许「气血」）：${s}`)
  if (/undefined|null|\[object/.test(s)) fail('残留词', `${at} 有缺失的值：${s}`)
}
// 原版有字、修仙版却留空或写了占位词，就是漏写（未开放的关卡除外）
const { render: _h, load: _hl, sound: _hs, ...hemoTexts } = hemo.theme
const had = new Map(collect(hemoTexts, 'theme', []))
for (const [at, s] of strings) {
  const lv = at.match(/^theme\.levels\.(\d)/)
  if (lv && xian.theme.levels[lv[1]].closed) continue
  if (/TODO|FIXME|待定/i.test(s) || (!s.trim() && had.get(at)?.trim())) fail('漏写', `${at}：原版「${had.get(at)}」，修仙版「${s}」`)
}
xian.theme.levels.forEach((l, i) => {
  if (l.boss.name.split(' · ').length !== 2) fail('格式', `levels.${i}.boss.name 必须是「A · B」：${l.boss.name}`)
})

// ───────── 4. 写死的中文 ─────────
const SKIP = { 'src/render/groundTex.ts': '路面字，只有写实版使用' }
const LATIN = BANNED.filter((w) => /^[\x20-\x7e]+$/.test(w))
function stripComments(s) {
  let o = '', q = null
  for (let i = 0; i < s.length;) {
    const c = s[i], n = s[i + 1]
    if (q) { o += c; if (c === '\\') { o += n; i += 2; continue } if (c === q || (c === '\n' && q !== '`')) q = null; i++; continue }
    if (c === '/' && n === '*') { let e = s.indexOf('*/', i + 2); if (e < 0) e = s.length; o += s.slice(i, e + 2).replace(/[^\n]/g, ' '); i = e + 2; continue }
    if (c === '/' && n === '/' && s[i - 1] !== ':') { while (i < s.length && s[i] !== '\n') i++; continue }
    if (c === "'" || c === '"' || c === '`') q = c
    o += c; i++
  }
  return o
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]))
let scanned = 0
for (const file of walk(path.join(root, 'src'))) {
  const rel = path.relative(root, file).replaceAll('\\', '/')
  if (!/\.([jt]sx?|css)$/.test(rel) || /^src\/theme\/(?!index)/.test(rel) || SKIP[rel]) continue
  scanned++
  stripComments(fs.readFileSync(file, 'utf8')).split(/\r?\n/).forEach((l, i) => {
    // 着色器写在模板字符串里，里面的 // 注释再去一次
    if (/console\.(warn|error|log)\(/.test(l)) return // 控制台，玩家看不见
    if (!rel.startsWith('src/theme/') && /from\s+['"].*theme\/(hemo|xianxia)['"]/.test(l)) fail('写死文案', `${rel}:${i + 1} 不能直接引用某个主题文件`)
    if (/['"`](hemo|xian)-/.test(l)) fail('存档', `${rel}:${i + 1} 存档键要用 THEME.storage 拼：${l.trim().slice(0, 100)}`)
    if (/[\u4e00-\u9fff]/.test(l.replace(/(^|[^:])\/\/.*$/, '$1')) || LATIN.some((w) => l.includes(w))) fail('写死文案', `${rel}:${i + 1} ${l.trim().slice(0, 100)}`)
  })
}

// 原版必须用自己的配乐、音效和渲染层
if (hemo.theme.sound || hemo.theme.load || Object.keys(hemo.theme.render).length) fail('原版', 'hemo 不能带 sound / load / render')

// ───────── 5. 存档键与 index.html ─────────
const expectKeys = (t, p) => { const wrong = t.read.filter((k) => !k.startsWith(p)); if (wrong.length) fail('存档', `${t.theme.id} 读了别的主题的键：${wrong.join()}`); const want = ['diff', 'meta', 'unlocked'].map((k) => p + k).join(); if (t.keys.join() !== want) fail('存档', `${t.theme.id} 的键是 ${t.keys.join()}，应为 ${want}`) }
expectKeys(hemo, 'hemo-')
expectKeys(xian, 'xian-')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
const { page } = hemo.theme
if (!html.includes(`<title>${page.title}</title>`)) fail('index.html', '标题和原版主题不一致')
if (!html.includes(`content="${page.color}"`)) fail('index.html', 'theme-color 和原版主题不一致')
if (!html.includes(`content="${page.search}"`)) fail('index.html', '搜索简介和原版主题不一致')
if (!decodeURIComponent(html).includes(page.icon)) fail('index.html', '图标和原版主题不一致')

// ───────── 结果 ─────────
if (errors.length) {
  console.error(errors.join('\n'))
  console.error(`\n没通过：${errors.length} 处问题`)
  process.exit(1)
}
console.log(`通过：比较 ${compared} 项，${themed} 项文字或颜色不同，其余完全一致；检查修仙文案 ${new Set(strings.map(([at]) => at)).size} 条，扫描源码 ${scanned} 个文件`)
process.exit(0)
