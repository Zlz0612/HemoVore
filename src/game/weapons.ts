// 武器库：每把武器 = 一套连段（AttackDef[]）+ 被动 + 视觉参数。玩法、动画、HUD 都从这里读。
const TAU = Math.PI * 2

/** 动作片段：写实版映射到 Mixamo 片段区间，Demo 版映射到程序化关键帧 */
export type AnimKey = 'swipeR' | 'swipeL' | 'bigR' | 'bigL' | 'slam' | 'thrust' | 'spin' | 'shoot'

export interface AttackDef {
  dur: number; hitAt: number; dmg: number; range: number; arc: number; knock: number; lunge: number; swing: number
  anim: AnimKey
  heavy?: boolean
  /** 出招期间整体旋转一圈 */
  spin?: boolean
  /** 命中的非精英被拽向玩家的速度 */
  pull?: number
  /** 命中附加流血（每秒伤害，持续 3 秒，可叠加） */
  bleed?: number
  /** 命中眩晕秒数（对精英同样生效） */
  stun?: number
  /** 前方地刺线：长度 / 半宽 / 伤害倍率 */
  line?: { len: number; w: number; mul: number }
  /** 远程弹：数量 / 扇形角 / 速度 / 存活 / 可贯穿数 */
  shots?: { n: number; spread: number; speed: number; life: number; pierce: number }
  /** 掷出回旋血镰 */
  boomerang?: boolean
  /** 突进斩：前冲速度（路径上的敌人全部受击） */
  blink?: number
}

export type WeaponRarity = 'base' | 'rare' | 'epic' | 'legend'
export type WeaponId = 'claw' | 'blade' | 'whip' | 'fangs' | 'maul' | 'scythe' | 'lance' | 'cannon'

export interface WeaponDef {
  id: WeaponId
  name: string
  /** 一句话战斗方式 */
  style: string
  desc: string
  rarity: WeaponRarity
  icon: string
  combo: AttackDef[]
  /** 出招时移动速度倍率 */
  moveMul: number
  /** 自带吸血比例 */
  lifesteal: number
  /** 额外暴击率 */
  crit: number
  /** 无视精英护甲 */
  pierceArmor: boolean
  /** 能否斩断子弹 */
  cutBullets: boolean
  /** 出招时自动吸附突进到目标 */
  assist: boolean
  /** 刀光颜色（线性 HDR）与宽度 */
  color: [number, number, number]
  slashW: number
  /** 挥击音效偏“刃” */
  bladeSfx: boolean
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  claw: {
    id: 'claw', name: '血爪', style: '均衡 · 快速三连', rarity: 'base', icon: '爪',
    desc: '双手血爪。出手快、硬直短，第三段是落地范围重击并刺出血棘。',
    combo: [
      { dur: 0.3, hitAt: 0.09, dmg: 15, range: 2.7, arc: 2.5, knock: 6, lunge: 5, swing: 1, anim: 'swipeR' },
      { dur: 0.3, hitAt: 0.09, dmg: 15, range: 2.7, arc: 2.5, knock: 6, lunge: 5, swing: -1, anim: 'swipeL' },
      { dur: 0.48, hitAt: 0.2, dmg: 34, range: 3.6, arc: TAU, knock: 15, lunge: 2, swing: 0, heavy: true, anim: 'slam' },
    ],
    moveMul: 0.5, lifesteal: 0, crit: 0, pierceArmor: false, cutBullets: true, assist: true,
    color: [3, 0.05, 0.08], slashW: 0.35, bladeSfx: false,
  },
  blade: {
    id: 'blade', name: '血刃', style: '长刃 · 大范围横扫', rarity: 'base', icon: '刃',
    desc: '从手腕长出的血刃。攻击距离与扇面更大，第三段原地回旋斩。',
    combo: [
      { dur: 0.42, hitAt: 0.15, dmg: 28, range: 4.6, arc: 3.3, knock: 9, lunge: 6, swing: 1, anim: 'bigR' },
      { dur: 0.42, hitAt: 0.15, dmg: 28, range: 4.6, arc: 3.3, knock: 9, lunge: 6, swing: -1, anim: 'bigL' },
      { dur: 0.62, hitAt: 0.26, dmg: 60, range: 5.6, arc: TAU, knock: 18, lunge: 3, swing: 2, heavy: true, anim: 'spin', spin: true },
    ],
    moveMul: 0.5, lifesteal: 0, crit: 0, pierceArmor: false, cutBullets: true, assist: true,
    color: [3, 0.05, 0.08], slashW: 0.5, bladeSfx: true,
  },
  whip: {
    id: 'whip', name: '血鞭', style: '中距离 · 拉拽控场', rarity: 'rare', icon: '鞭',
    desc: '8 米长的血鞭。远距离抽打，第三段把整片敌人拽到脚下——接吞噬或血爆。',
    combo: [
      { dur: 0.38, hitAt: 0.16, dmg: 17, range: 7.5, arc: 1.3, knock: 4, lunge: 0, swing: 1, anim: 'swipeR' },
      { dur: 0.38, hitAt: 0.16, dmg: 17, range: 7.5, arc: 1.3, knock: 4, lunge: 0, swing: -1, anim: 'swipeL' },
      { dur: 0.56, hitAt: 0.24, dmg: 26, range: 8.5, arc: 2.8, knock: 0, lunge: 0, swing: 1, heavy: true, anim: 'bigR', pull: 17 },
    ],
    moveMul: 0.7, lifesteal: 0, crit: 0, pierceArmor: false, cutBullets: true, assist: false,
    color: [3, 0.15, 0.7], slashW: 0.18, bladeSfx: true,
  },
  fangs: {
    id: 'fangs', name: '双生獠牙', style: '极速四连 · 叠加流血', rarity: 'rare', icon: '牙',
    desc: '两把短獠牙。攻速极快、暴击率高，每次命中叠加流血；第四段瞬身穿刺，路径上全部受击。',
    combo: [
      { dur: 0.2, hitAt: 0.06, dmg: 9, range: 2.4, arc: 2.2, knock: 3, lunge: 4, swing: 1, anim: 'swipeR', bleed: 5 },
      { dur: 0.2, hitAt: 0.06, dmg: 9, range: 2.4, arc: 2.2, knock: 3, lunge: 4, swing: -1, anim: 'swipeL', bleed: 5 },
      { dur: 0.22, hitAt: 0.07, dmg: 11, range: 2.6, arc: 2.4, knock: 4, lunge: 4, swing: 1, anim: 'swipeR', bleed: 5 },
      { dur: 0.42, hitAt: 0.12, dmg: 28, range: 2.6, arc: 1.6, knock: 8, lunge: 0, swing: -1, heavy: true, anim: 'thrust', blink: 44, bleed: 8 },
    ],
    moveMul: 0.85, lifesteal: 0, crit: 0.18, pierceArmor: false, cutBullets: true, assist: true,
    color: [3.4, 0.1, 0.1], slashW: 0.22, bladeSfx: true,
  },
  maul: {
    id: 'maul', name: '骨锤', style: '慢速重击 · 破甲震地', rarity: 'epic', icon: '锤',
    desc: '血肉包裹的巨型骨锤。每一击都向前震出地刺，无视精英护甲；第三段跃起砸地，眩晕范围内所有敌人。',
    combo: [
      { dur: 0.7, hitAt: 0.32, dmg: 58, range: 3.8, arc: 2.4, knock: 14, lunge: 3, swing: 1, anim: 'bigR', line: { len: 7, w: 1.4, mul: 0.6 } },
      { dur: 0.7, hitAt: 0.32, dmg: 58, range: 3.8, arc: 2.4, knock: 14, lunge: 3, swing: -1, anim: 'bigL', line: { len: 7, w: 1.4, mul: 0.6 } },
      { dur: 1.0, hitAt: 0.5, dmg: 130, range: 6.2, arc: TAU, knock: 22, lunge: 2, swing: 0, heavy: true, anim: 'slam', stun: 1.6 },
    ],
    moveMul: 0.35, lifesteal: 0, crit: 0, pierceArmor: true, cutBullets: true, assist: true,
    color: [2.8, 0.7, 0.12], slashW: 0.7, bladeSfx: false,
  },
  scythe: {
    id: 'scythe', name: '血镰', style: '超宽收割 · 吸血续航', rarity: 'epic', icon: '镰',
    desc: '240° 的收割横扫，造成伤害的 4% 转为生命；第三段掷出回旋血镰，往返两次贯穿。',
    combo: [
      { dur: 0.46, hitAt: 0.17, dmg: 24, range: 5.2, arc: 4.2, knock: 8, lunge: 4, swing: 1, anim: 'bigR' },
      { dur: 0.46, hitAt: 0.17, dmg: 24, range: 5.2, arc: 4.2, knock: 8, lunge: 4, swing: -1, anim: 'bigL' },
      { dur: 0.55, hitAt: 0.2, dmg: 42, range: 5.2, arc: TAU, knock: 10, lunge: 2, swing: 2, heavy: true, anim: 'spin', spin: true, boomerang: true },
    ],
    moveMul: 0.55, lifesteal: 0.04, crit: 0, pierceArmor: false, cutBullets: true, assist: true,
    color: [1.8, 0.05, 2.6], slashW: 0.55, bladeSfx: true,
  },
  lance: {
    id: 'lance', name: '荆棘长矛', style: '直线突刺 · 长距贯穿', rarity: 'rare', icon: '矛',
    desc: '窄而长的突刺，可以隔着人群点杀枪手；第三段在前方掀起 14 米的血棘长廊。',
    combo: [
      { dur: 0.34, hitAt: 0.12, dmg: 32, range: 6.8, arc: 0.6, knock: 12, lunge: 7, swing: 0, anim: 'thrust' },
      { dur: 0.34, hitAt: 0.12, dmg: 32, range: 6.8, arc: 0.6, knock: 12, lunge: 7, swing: 0, anim: 'thrust' },
      { dur: 0.6, hitAt: 0.24, dmg: 48, range: 7, arc: 0.7, knock: 16, lunge: 4, swing: 0, heavy: true, anim: 'thrust', line: { len: 14, w: 2.2, mul: 1.3 } },
    ],
    moveMul: 0.55, lifesteal: 0, crit: 0.06, pierceArmor: false, cutBullets: false, assist: true,
    color: [3, 0.35, 0.05], slashW: 0.25, bladeSfx: true,
  },
  cannon: {
    id: 'cannon', name: '血噬炮', style: '远程射击 · 走位风筝', rarity: 'legend', icon: '炮',
    desc: '把手臂异化成血肉炮管。左键连射贯穿血弹，第四发是近距离霰射并把自己向后推开。',
    combo: [
      { dur: 0.19, hitAt: 0.04, dmg: 18, range: 0, arc: 0, knock: 5, lunge: 0, swing: 0, anim: 'shoot', shots: { n: 1, spread: 0, speed: 50, life: 0.6, pierce: 2 } },
      { dur: 0.19, hitAt: 0.04, dmg: 18, range: 0, arc: 0, knock: 5, lunge: 0, swing: 0, anim: 'shoot', shots: { n: 1, spread: 0, speed: 50, life: 0.6, pierce: 2 } },
      { dur: 0.19, hitAt: 0.04, dmg: 18, range: 0, arc: 0, knock: 5, lunge: 0, swing: 0, anim: 'shoot', shots: { n: 1, spread: 0, speed: 50, life: 0.6, pierce: 2 } },
      { dur: 0.5, hitAt: 0.1, dmg: 15, range: 0, arc: 0, knock: 14, lunge: -14, swing: 0, heavy: true, anim: 'shoot', shots: { n: 7, spread: 0.6, speed: 40, life: 0.36, pierce: 1 } },
    ],
    moveMul: 0.75, lifesteal: 0, crit: 0.05, pierceArmor: false, cutBullets: false, assist: false,
    color: [3, 0.1, 0.1], slashW: 0.3, bladeSfx: false,
  },
}

export const WEAPON_LIST = Object.values(WEAPONS)
export const RARITY_NAME: Record<WeaponRarity, string> = { base: '初始', rare: '稀有', epic: '史诗', legend: '传说' }
export const W_RARITY_COLOR: Record<WeaponRarity, string> = { base: '#c9b9b9', rare: '#4da6ff', epic: '#c86bff', legend: '#ffb347' }
/** 精炼：重复抽到同一把武器，每级伤害 +10%，最高 5 级 */
export const MAX_REFINE = 5
export const refineMul = (lv: number) => 1 + 0.1 * (Math.max(1, lv) - 1)
