// 主题：同一套玩法换一套题材。这里列出的就是主题能覆盖的全部内容——
// 名称、描述、图标字、颜色、氛围、渲染组件、配乐音色。数值不在类型里，写进主题文件会直接编译报错。
import type { ComponentType } from 'react'
import type { SoundKit } from '../game/audio'
import type { Atmos, Difficulty, EnemyType, Rarity } from '../game/config'
import type { WeaponId, WeaponRarity } from '../game/weapons'

export type ThemeId = 'hemo' | 'xianxia'
export type RGB = [number, number, number]
export type UpgradeId = 'claw' | 'frenzy' | 'heart' | 'siphon' | 'lifesteal' | 'split' | 'spearboom' | 'dash' | 'haste' | 'orbs' | 'corpse' | 'thorns' | 'glutton' | 'giant'

export interface TitleSub { title: string; sub: string }
export interface NameSub { name: string; sub: string }
export interface NameDesc { name: string; desc: string }
export interface NameDescIcon extends NameDesc { icon: string }
export interface WeaponText extends NameDescIcon { /** 一句话战斗方式 */ style: string }

export interface LevelText<Waves extends readonly TitleSub[]> {
  name: string; place: string; desc: string
  /** 关卡卡片上的规模 / 机制说明 */
  size: string; feature: string
  waves: Waves
  /** 名称必须是「A · B」：狂暴横幅会取 ` · ` 前面那段 */
  boss: NameSub
  /** 地面阵图上的字，一格一个。没有阵图的主题不写 */
  sigil?: string
  /** 未开放：卡片只显示序号和锁，不能进入，也不会被解锁 */
  closed?: boolean
}
type W4 = readonly [TitleSub, TitleSub, TitleSub, TitleSub]
type W5 = readonly [TitleSub, TitleSub, TitleSub, TitleSub, TitleSub]

/** 局内特效的命名颜色。敌人爆炸、地面红圈、冲锋线不在这里：危险预警色所有主题统一，写死在代码里 */
export interface FxColors {
  /** 瞬身穿刺的刀光 */
  blink: RGB
  /** 远程武器的出手闪光 */
  muzzle: RGB
  /** 落地重击：冲击波 / 重锤火星 */
  slamWave: RGB; slamSpark: RGB
  novaOuter: RGB; novaInner: RGB
  evolve: RGB
  devour: RGB
  devourBossOuter: RGB; devourBossInner: RGB
  /** 右键飞矛和远程弹的拖尾 */
  spearTrail: RGB; boltTrail: RGB
  /** 玩家技能引发的爆裂 */
  burst: RGB
  /** 可吞噬目标脚下的提示圈 / 玩家吸取范围圈 */
  devourHint: RGB; absorb: RGB
  /** 首领：登场、砸地、光束、召唤、狂暴 */
  bossLandWave: RGB; bossLandSpark: RGB
  bossSlamWave: RGB; bossSlamSpark: RGB
  bossBeamCharge: RGB; bossBeamSpark: RGB
  bossSummon: RGB; bossRage: RGB
  /** 会伤人的扩散冲击环 */
  shockRing: RGB
}

/** 地面残留（血迹 / 灵力残痕） */
export interface DecalColors {
  edge: RGB; core: RGB; dry: RGB
  /** 斜看时的反光 */
  sheen: RGB
  /** 自发光，[0,0,0] = 不发光 */
  glow: RGB
}

/** 颜色。三元组是线性 HDR 值，大于 1 会触发辉光 */
export interface ThemeColors {
  fx: FxColors
  /** 液态材质：武器、地刺、飞矛、环绕物共用 */
  liquid: { base: string; emissive: string }
  decal: DecalColors
  /** 掉落的货币。gem = 菱形晶石，coin = 圆片 */
  pickup: { shape: 'coin' | 'gem'; color: string; emissive: RGB; line: string }
  /** 地面预警底下压暗多少（0~1）。预警色不变，只是让它不被别的特效冲淡；0 = 不处理 */
  dangerShade: number
  enemyBody: Record<EnemyType, RGB>
  enemyAccent: Record<EnemyType, RGB>
  /** 刀光 */
  weapon: Record<WeaponId, RGB>
  rarity: Record<Rarity, string>
  weaponRarity: Record<WeaponRarity, string>
}

/** 渲染组件：没写的部件沿用 src/render/v1/。必须动态导入，这样别的主题不会下载它，game/ 也不会依赖渲染层 */
type Lazy<P = object> = () => Promise<{ default: ComponentType<P> }>
export interface ThemeRender {
  City?: Lazy<{ level: number }>
  Blood?: Lazy
  Enemies?: Lazy
  Player?: Lazy
  Boss?: Lazy
  /** 飞行物：敌人子弹、玩家的飞矛 / 远程弹 / 回旋镰，以及榴弹和导弹的下落物 */
  Projectiles?: Lazy
  /** Q 大招的地刺：读 fx.ts 的 ult，代替默认的小地刺 */
  Ultimate?: Lazy
  /** 关卡天气。kind 来自 arena.ts */
  Weather?: Lazy<{ kind: 'none' | 'rain' | 'ash' }>
}

/** 局内横幅与提示 */
export interface WorldText {
  poiseBreak: TitleSub
  enrage: { title: (boss: string) => string; sub: string }
  execute: TitleSub
  executePrompt: string
  weaponSwitch: (name: string, style: string) => string
  spearNoBlood: string
  evolve: (stage: string) => string
  novaCd: (s: string) => string
  novaNoBlood: (cost: number) => string
  devourCd: (s: string) => string
  devourNone: string
  devourElite: (enemy: string) => string
  victory: TitleSub
  bruteWall: string
  bossWall: string
  bossSummon: string
  mortar: string
  waveClear: string
  waveClearNext: string
  waveClearBoss: string
}

/** 界面文字。标了「富文本」的可以用 **粗体** */
export interface UIText {
  corner: { mute: string; muteOn: string; muteOff: string; quality: string; high: string; low: string }
  hud: {
    logo: string
    level: (no: number, name: string) => string
    finalWave: string
    wave: (n: number, total: number) => string
    left: string; kills: string; mass: string
    enraged: string; broken: string
    hp: string; blood: string
    keyLeft: string; keyRight: string; keySpace: string
    comboHits: (n: number) => string
    cost: (n: number) => string
    spear: string; dash: string; dashSub: string; devour: string; devourSub: string; nova: string
    weaponSlots: string
    stunned: string
    /** 连击文字，对应 3 / 10 / 20 / 50 连 */
    combo: [string, string, string, string]
  }
  /** 敌人头顶血条的附加文字（由 CSS 伪元素显示） */
  overlay: { devourable: string; stunned: string }
  /** rows 为富文本 */
  help: { title: string; hide: string; rows: string[] }
  title: {
    name: string; en: string; tag: string
    start: string
    /** 画面风格选项；null = 只有一种画面，不显示 */
    demo: null | { name: string; sub: string }
    meta: string[]
    /** 富文本 */
    keys: string[]
    credit: string
  }
  levels: {
    title: string; sub: string; diff: string
    locked: (prev: string) => string
    closed: string
    foot: (waves: number, hp: string, coin: number) => string
    firstClear: (n: number) => string
    loadout: string; back: string
    go: (level: string) => string
  }
  upgrade: { title: string; sub: string; rarity: Record<Rarity, string>; owned: (n: number) => string }
  pause: { title: string; resume: string; armory: string; restart: string; levels: string; toTitle: string }
  end: {
    win: TitleSub
    /** 通关最后一关 */
    winFinal: TitleSub
    lose: TitleSub
    coins: string; firstClear: string; owned: string; tickets: string
    unlocked: (no: number, name: string) => string
    time: string; kills: string; devours: string; maxCombo: string; maxMass: string; damage: string; score: string
    next: (level: string) => string
    againWin: string; againLose: string
    gachaReady: (n: number) => string
  }
  arsenal: {
    armory: string; gacha: string; toGacha: string; back: string
    coinTip: string; ticketTip: string
    slots: string; emptySlot: string
    unequip: (weapon: string) => string
    slotsTip: string
    unknown: string
    refineLv: (n: number) => string
    notOwned: (weapon: string) => string
    combo: string; comboN: (n: number) => string
    dmg: string; moveMul: string
    refine: string; refineVal: (lv: number, max: number, mul: string) => string
    lifesteal: string; crit: string
    pierce: string; pierceVal: string
    note: string; noCut: string
    equipped: (slot: number) => string
    equip: (slot: number) => string
    goGacha: string
  }
  gacha: {
    intro: string
    /** 富文本 */
    pity: (left: number, owned: number, total: number) => string
    dup: (max: number, refund: number) => string
    buy1: string; buy10: string; discount: string
    draw1: string; draw10: string
    poor: string
    isNew: string; newWeapon: string
    maxed: (refund: number) => string
    refined: (lv: number) => string
    next: string
  }
}

export interface MenuCam { r: number; y: number; look: number }
export interface Theme {
  id: ThemeId
  /** localStorage 键前缀，各主题存档互不影响 */
  storage: string
  /** 浏览器标签页。icon 是 SVG 源码 */
  page: { title: string; color: string; icon: string; search: string }
  /** 标题页的主题切换按钮 */
  switchTo: { id: ThemeId; label: string }
  enemies: Record<EnemyType, string>
  weapons: Record<WeaponId, WeaponText>
  weaponRarity: Record<WeaponRarity, string>
  diffs: Record<Difficulty, NameDesc>
  /** 四个体型阶段；第一阶段的 sub 不显示 */
  stages: [NameSub, NameSub, NameSub, NameSub]
  upgrades: Record<UpgradeId, NameDescIcon>
  levels: [LevelText<W4>, LevelText<W4>, LevelText<W5>]
  /** 楼栋招牌上的字，16 个循环使用。竖排的写两三个字，横排的尽量短（见 City.tsx 的 SIGNS） */
  signs: string[]
  world: WorldText
  ui: UIText
  colors: ThemeColors
  atmos: [Atmos, Atmos, Atmos]
  /** 标题页和选关页的环绕镜头，三关各一个：离场地中心的距离、机位高度、看向的高度 */
  menuCam: [MenuCam, MenuCam, MenuCam]
  render: ThemeRender
  /** 配乐和「血肉」音效；没写就用原版的。动态导入，别的主题不会下载 */
  sound?: () => Promise<{ default: SoundKit }>
  /** 首次渲染前要等的东西（样式表、字体），用动态导入，别的主题不会下载 */
  load?: () => Promise<unknown>
}
