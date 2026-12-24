// 修仙版。游戏名只写在 NAME 和 NAME_EN 这两行（标题页、标签页、局内角标都从这里取），改名改这里。
// 描述按武器和机缘的实际效果写，不能写出不存在的功能。
import { hemo } from './hemo'
import type { LevelText, Theme, TitleSub } from './types'

const NAME = '噬灵'
const NAME_EN = 'SHI LING'
const spaced = (s: string) => [...s].join(' ')

// 第二、三关未开放：玩家看不到内容，只留占位
const none: TitleSub = { title: '未开放', sub: '' }
const closed = <W extends readonly TitleSub[]>(waves: W): LevelText<W> => ({
  name: '未开放', place: '', desc: '', size: '', feature: '', waves, boss: { name: '未开放 · 未开放', sub: '' }, closed: true,
})

export const xianxia: Theme = {
  id: 'xianxia',
  storage: 'xian-',
  page: {
    title: `${NAME} · 修仙版`,
    color: '#0c1518',
    search: `${NAME}是一款网页 3D 动作肉鸽游戏 demo 的修仙版：从镇魔台下破封而出，斩退宗门弟子、汲取灵气、夺元壮大法身。用键盘移动、鼠标瞄准，用法宝、灵剑和噬灵地刺战斗，四劫过后迎战护宗金身。`,
    icon: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><circle cx='32' cy='32' r='25' fill='#0f2328' stroke='#4fe0c0' stroke-width='5'/><path d='M32 7a12.5 12.5 0 0 1 0 25 12.5 12.5 0 0 0 0 25 25 25 0 0 0 0-50z' fill='#4fe0c0'/></svg>",
  },
  switchTo: { id: 'hemo', label: '都市版' },

  enemies: { thug: '外门弟子', gunner: '符修弟子', brute: '镇山力士', hunter: '执法剑修', bomber: '爆符傀儡' },

  weapons: {
    claw: { name: '玄阴爪', style: '均衡 · 快速三连', icon: '爪', desc: '双手凝出玄阴爪影。出手快、硬直短，第三段是落地范围重击并刺出灵棘。' },
    blade: { name: '斩灵刀', style: '长刀 · 大范围横扫', icon: '刀', desc: '以灵力凝成的长刀。攻击距离与扇面更大，第三段原地回旋斩。' },
    whip: { name: '缚灵索', style: '中距离 · 拉拽控场', icon: '索', desc: '8 米长的灵索。远距离抽打，第三段把整片敌人拽到脚下——接夺元或噬灵。' },
    fangs: { name: '双蛟刺', style: '极速四连 · 叠加蚀灵', icon: '刺', desc: '两把蛟骨短刺。攻速极快、暴击率高，每次命中叠加蚀灵（首领除外）；第四段瞬身穿刺，路径上全部受击。' },
    maul: { name: '镇岳锤', style: '慢速重击 · 破甲震地', icon: '锤', desc: '重若山岳的巨锤，无视精英护甲。前两击向前震出地刺；第三段跃起砸地，眩晕范围内的敌人（首领除外）。' },
    scythe: { name: '摄魂镰', style: '超宽收割 · 噬元续航', icon: '镰', desc: '240° 的收割横扫，造成伤害的 4% 转为气血；第三段掷出回旋镰影，往返两次贯穿。' },
    lance: { name: '青冥枪', style: '直线突刺 · 长距贯穿', icon: '枪', desc: '窄而长的突刺，可以隔着人群点杀符修；第三段在前方掀起 14 米的灵棘长廊。' },
    cannon: { name: '噬灵葫芦', style: '远程射击 · 走位风筝', icon: '葫', desc: '吞吐灵力的紫皮葫芦。左键连射贯穿灵弹，第四发是近距离散射并把自己向后推开。' },
  },
  weaponRarity: { base: '凡品', rare: '灵品', epic: '玄品', legend: '天品' },

  diffs: {
    normal: { name: '普通', desc: '体验爽快割草' },
    hard: { name: '困难', desc: '伤害更高、回复减少，需要走位' },
    nightmare: { name: '噩梦', desc: '一步走错就会被重新封印' },
  },

  stages: [
    { name: '炼气', sub: '' },
    { name: '筑基', sub: '灵气化形，缠身而舞' },
    { name: '金丹', sub: '剑影随身，出手更远' },
    { name: '元婴', sub: '法身已成，满山皆惊' },
  ],

  upgrades: {
    claw: { name: '淬体诀', desc: '近战伤害 +25%', icon: '淬' },
    frenzy: { name: '疾风剑意', desc: '攻击速度 +18%', icon: '疾' },
    heart: { name: '洗髓丹', desc: '最大气血 +40，并完全治愈', icon: '丹' },
    siphon: { name: '纳灵诀', desc: '汲取灵气时获得的灵力与回复 +40%', icon: '纳' },
    lifesteal: { name: '噬元功', desc: '造成伤害的 5% 转化为气血', icon: '噬' },
    split: { name: '分光剑影', desc: '灵剑额外飞出 2 把（扇形）', icon: '分' },
    spearboom: { name: '剑气迸裂', desc: '灵剑飞行终点爆炸，伤害 +40%', icon: '裂' },
    dash: { name: '缩地成寸', desc: '遁影冷却 -35%，遁影穿过敌人造成伤害', icon: '缩' },
    haste: { name: '聚灵阵', desc: '灵剑、噬灵、夺元冷却 -25%', icon: '聚' },
    orbs: { name: '护体剑丸', desc: '3 颗剑丸环绕身体，持续绞杀', icon: '丸' },
    corpse: { name: '灵爆', desc: '敌人死亡时灵力爆裂，波及周围（可连锁）', icon: '爆' },
    thorns: { name: '荆棘符', desc: '受击时地面刺出灵棘反击', icon: '符' },
    glutton: { name: '饕餮诀', desc: '夺元回复 +60%，法身成长 +50%', icon: '饕' },
    giant: { name: '法天象地', desc: '法身立即 +0.35，最大气血 +25', icon: '法' },
  },

  levels: [
    {
      name: '破封', place: '镇魔台', desc: '你在镇魔台下醒来，撕开宗门第一道防线。',
      size: '开阔石坪 · 四条山道', feature: '无特殊机制，熟悉法宝与夺元',
      waves: [
        { title: '第一劫 · 封印松动', sub: '夺他们的灵力，补你的法身' },
        { title: '第二劫 · 符阵合围', sub: '符修会拉开距离；「爆符傀儡」靠近就会引爆，提前击杀可引发连锁' },
        { title: '第三劫 · 力士镇山', sub: '精英「镇山力士」：一身石甲，冲锋撞墙会眩晕' },
        { title: '第四劫 · 执法堂', sub: '精英「执法剑修」：身法极快，投掷雷符，注意地面红圈' },
      ],
      boss: { name: '镇魔金身 · 初相', sub: '护宗法相 · 山门最后一道禁制' },
    },
    closed([none, none, none, none]),
    closed([none, none, none, none, none]),
  ],

  signs: ['镇魔', '戒律', '道', '禁地', '镇', '问道', '守戒', '镇山', '戒', '禁行', '大道', '禁', '镇邪', '持戒', '道法', '封禁'],

  world: {
    poiseBreak: { title: '金身破防！', sub: '法相失衡——全力出手' },
    enrage: { title: (boss) => `${boss} · 狂暴`, sub: '法相震怒，金光化赤' },
    execute: { title: '夺元', sub: '靠近并按 F 吞下镇魔金身' },
    executePrompt: '按 F 吞下镇魔金身',
    weaponSwitch: (name, style) => `${name} · ${style}`,
    spearNoBlood: '灵力不足——击杀敌人汲取灵气',
    evolve: (stage) => `突破 · ${stage}`,
    novaCd: (s) => `噬灵冷却中 ${s}s`,
    novaNoBlood: (cost) => `噬灵需要 ${cost} 灵力`,
    devourCd: (s) => `夺元冷却中 ${s}s`,
    devourNone: '附近没有可夺元的目标（精英需削弱至 35% 以下）',
    devourElite: (enemy) => `按 F 夺元「${enemy}」`,
    victory: { title: '山门已破', sub: '满山灵气，尽归一身。' },
    bruteWall: '力士撞墙眩晕——趁现在！',
    bossWall: '金身撞墙——反击！',
    bossSummon: '山门钟响，弟子来援——夺元可回气血',
    mortar: '落雷预警——离开红圈',
    waveClear: '此劫已过',
    waveClearNext: '择一份机缘',
    waveClearBoss: '山门深处，金光坠落……',
  },

  ui: {
    corner: { mute: '静音 [M]', muteOn: '静音', muteOff: '取消静音', quality: '画质（性能不足时会自动降级）', high: '高画质', low: '流畅' },
    hud: {
      logo: NAME,
      level: (no, name) => `第 ${no} 关 · ${name}`,
      finalWave: '终劫 · 镇魔金身',
      wave: (n, total) => `第 ${n} / ${total} 劫`,
      left: '剩余', kills: '斩敌', mass: '法身',
      enraged: '狂暴', broken: '破防',
      hp: '气血', blood: '灵力',
      keyLeft: '左键', keyRight: '右键', keySpace: '空格',
      comboHits: (n) => `${n} 段连击`,
      cost: (n) => `耗灵 ${n}`,
      spear: '灵剑', dash: '遁影', dashSub: '无敌帧', devour: '夺元', devourSub: '气血·成长', nova: '噬灵',
      weaponSlots: '法宝槽位',
      stunned: '受 创',
      combo: ['连 斩', '夺 魄', '屠 灵', '魔 临'],
    },
    overlay: { devourable: ' · 可夺元[F]', stunned: '眩晕 ' },
    help: {
      title: '操作', hide: '[H] 隐藏',
      rows: [
        '**WASD** 移动　**鼠标** 瞄准',
        '**左键** 连击（最后一段为重击）',
        '**右键** 御出灵剑（贯穿，消耗灵力）',
        '**空格** 遁影闪避　**1/2/3 · Tab · 滚轮** 切换法宝',
        '**F** 夺元附近敌人：回复气血 + 法身成长',
        '**Q** 噬灵：四周地刺破土（灵力 ≥ 50，冷却 14s）',
        '击杀掉落**灵石**，可在炼器台炼出新法宝',
      ],
    },
    title: {
      name: spaced(NAME), en: NAME_EN, tag: '夺尽满山灵气。每一缕，都让你的法身更高一尺。',
      start: '开始',
      demo: null,
      meta: ['第一关可玩', '8 件法宝', '一局约 6–10 分钟', '键盘 + 鼠标'],
      keys: ['**WASD** 移动', '**左键** 连击', '**右键** 灵剑', '**空格** 遁影', '**F** 夺元', '**Q** 噬灵', '**1/2/3** 切换法宝'],
      touchWarn: '检测到触屏设备：本作需要键盘与鼠标操作，建议在电脑上游玩。',
      credit: 'Web Demo · React Three Fiber · 程序化音效',
    },
    levels: {
      title: '选择关卡', sub: '目前只开放第一关 · Enter 出发 · Esc 返回', diff: '难度',
      locked: (prev) => `通关「${prev}」后解锁`,
      closed: '未开放',
      foot: (waves, hp, coin) => `${waves} 劫 + 首领 · 敌人强度 ×${hp} · 灵石 ×${coin}`,
      firstClear: (n) => `首通 +${n} 符`,
      loadout: '随身法宝：', back: '返回',
      go: (level) => `出发 · ${level}`,
    },
    upgrade: { title: '机缘', sub: '择一机缘（按 1 / 2 / 3）', rarity: { common: '凡品', rare: '灵品', epic: '玄品' }, owned: (n) => `已有 ${n}` },
    pause: { title: '暂停', resume: '继续 [Esc]', armory: '法宝阁 · 换装', restart: '重新开始本关', levels: '选择关卡', toTitle: '返回标题' },
    end: {
      win: { title: '山门已破', sub: '满山灵气，尽归一身。' },
      winFinal: { title: '山门已破', sub: '满山灵气，尽归一身。' },
      lose: { title: '你被重新封印', sub: '阵纹合拢……但执念不散。' },
      coins: '本局灵石', firstClear: '首次通关', owned: '持有', tickets: '炼器符',
      unlocked: (no, name) => `新关卡已解锁：第 ${no} 关 · ${name}`,
      time: '用时', kills: '击杀', devours: '夺元', maxCombo: '最高连斩', maxMass: '最大法身', damage: '总伤害', score: '评分',
      next: (level) => `下一关 · ${level}`,
      againWin: '再玩一次', againLose: '再来一局',
      gachaReady: (n) => `炼器台 · ${n} 次可炼`,
    },
    arsenal: {
      armory: '法宝阁', gacha: '炼器台', toGacha: '前往炼器台', back: '返回 [Esc]',
      coinTip: '灵石：击杀敌人掉落', ticketTip: '炼器符',
      slots: '随身法宝', emptySlot: '空槽位',
      unequip: (weapon) => `卸下${weapon}`,
      slotsTip: '选中槽位，再点下方法宝装备 · 局内按 1 / 2 / 3 或 Tab 切换',
      unknown: '？？？',
      refineLv: (n) => `祭炼 ${n}`,
      notOwned: (weapon) => `${weapon}（未炼成）`,
      combo: '连段', comboN: (n) => `${n} 段`,
      dmg: '每段伤害', moveMul: '出招移速',
      refine: '祭炼', refineVal: (lv, max, mul) => `${lv} / ${max}（伤害 ×${mul}）`,
      lifesteal: '噬元', crit: '额外暴击',
      pierce: '破甲', pierceVal: '无视精英护甲',
      note: '注意', noCut: '不能斩断符弹',
      equipped: (slot) => `已在槽位 ${slot}`,
      equip: (slot) => `装备到槽位 ${slot}`,
      goGacha: '去炼器台炼制',
    },
    gacha: {
      intro: '以灵石换取炼器符，炼出新的法宝。',
      pity: (left, owned, total) => `再炼 **${left}** 次内必出玄品及以上 · 未拥有的法宝出现概率 ×3 · 已收集 ${owned} / ${total}`,
      dup: (max, refund) => `重复获得：祭炼 +1（伤害 +10%，最高 ${max} 级），满级返还 ${refund} 灵石`,
      buy1: '兑换 1 张', buy10: '兑换 10 张', discount: '（九折）',
      draw1: '炼 1 次', draw10: '炼 10 次',
      poor: '灵石不足：在关卡中击杀敌人收集灵石，首次通关还会赠送炼器符。',
      isNew: 'NEW', newWeapon: '炼成新法宝',
      maxed: (refund) => `祭炼已满 · +${refund} 灵石`,
      refined: (lv) => `祭炼 → ${lv}`,
      next: '点击任意处继续',
    },
  },

  // 玩家和灵力：青碧、月白、暗紫、淡金。会伤人的东西只用红、橙、赤金，两边不混用。
  colors: {
    fx: {
      blink: [0.7, 3, 1.5], muzzle: [1.8, 2.6, 1.6],
      slamWave: [0.25, 2.4, 1.8], slamSpark: [2.2, 2.0, 1.2],
      novaOuter: [0.05, 0.7, 0.52], novaInner: [0.2, 0.72, 0.6],
      evolve: [1.2, 3, 2.4], devour: [0.9, 0.6, 2.8],
      devourBossOuter: [0.3, 2.8, 2.2], devourBossInner: [1.6, 0.9, 3.6],
      spearTrail: [0.35, 2.2, 1.9], boltTrail: [0.9, 2.2, 1.4],
      burst: [0.25, 2.6, 1.9],
      devourHint: [0.5, 3, 2.3], absorb: [0.1, 1.7, 1.3],
      bossLandWave: [3, 1.5, 0.35], bossLandSpark: [3, 2.2, 0.9],
      bossSlamWave: [3, 1.2, 0.25], bossSlamSpark: [3, 1.9, 0.6],
      bossBeamCharge: [3.2, 2.2, 0.7], bossBeamSpark: [3.2, 2, 0.5],
      bossSummon: [2.8, 1.9, 0.7], bossRage: [3.2, 0.9, 0.2],
      shockRing: [3.2, 0.75, 0.12],
    },
    liquid: { base: '#06302c', emissive: '#2fe6c2' },
    decal: { edge: [0.012, 0.085, 0.072], core: [0.006, 0.045, 0.042], dry: [0.012, 0.05, 0.055], sheen: [0.012, 0.05, 0.045], glow: [0.02, 0.24, 0.185] },
    pickup: { shape: 'gem', color: '#bfeee0', emissive: [0.35, 0.95, 0.75], line: '#1d5a4e' },
    dangerShade: 0.6,
    // 月白道袍配门派色
    enemyBody: { thug: [0.19, 0.225, 0.27], gunner: [0.24, 0.19, 0.105], brute: [0.07, 0.076, 0.08], hunter: [0.022, 0.032, 0.085], bomber: [0.12, 0.058, 0.02] },
    enemyAccent: { thug: [2.2, 1.5, 0.8], gunner: [3, 1.9, 0.3], brute: [3.2, 0.9, 0.1], hunter: [2.6, 0.3, 2.0], bomber: [4, 1.4, 0.1] },
    weapon: {
      claw: [0.2, 2.9, 2.1], blade: [1.9, 2.4, 3], whip: [1.1, 0.4, 3], fangs: [0.7, 3, 0.7],
      maul: [2.5, 2.05, 1.1], scythe: [2.5, 0.7, 2.7], lance: [0.25, 1.5, 3.2], cannon: [1.9, 2.6, 1.5],
    },
    rarity: { common: '#c9c6b4', rare: '#4fe0c0', epic: '#b99af2' },
    weaponRarity: { base: '#c9c6b4', rare: '#4fe0c0', epic: '#b99af2', legend: '#e8c878' },
  },
  atmos: [
    { bg: '#22343a', fog: '#3d5258', fogD: 0.009, sky: '#b8d4d0', ground: '#1b2a30', key: '#ffe2b0', rim: '#7fd0c0', light: { sky: 6.2, key: 3.2, rim: 1.6, ambient: 0.9 } },
    hemo.atmos[1], hemo.atmos[2], // 未开放
  ],
  // 放低机位，让殿宇、山门和远山入镜
  menuCam: { r: 34, y: 8.5, look: 8.5 },
  render: {
    City: () => import('../render/xianxia/City'),
    Blood: () => import('../render/xianxia/Blood'),
    Player: () => import('../render/xianxia/Player'),
    Boss: () => import('../render/xianxia/Boss'),
    Enemies: () => import('../render/xianxia/Enemies'),
    Projectiles: () => import('../render/xianxia/Projectiles'),
    Ultimate: () => import('../render/xianxia/Ultimate'),
  },
  sound: () => import('./xianxia.sound'),
  load: () => import('./xianxia.load').then((m) => m.ready),
}
