// 三关各自的场景观感：只有颜色、天气和布景取舍，布局和碰撞仍然全部来自 arena.ts。
// 一：月夜山门（青灰）  二：雨中坊巷（靛青）  三：黎明山巅，场地悬在云海上（紫灰、暖光）
import * as THREE from 'three'
import type { V3 } from './kit'

export interface Look {
  /** 殿宇、栏杆的明暗和冷暖，乘在顶点色上 */
  stone: V3
  /** 瓦色的乘数；不写就是模型原来的青瓦 */
  roof?: V3
  ground: { base: string; road: string; plaza: string; /** 积水：0 = 干 */ wet: number }
  /** 阵图：发光颜色、直径的一半（米）、石面底色的乘数 */
  sigil: { glow: V3; r: number; tint: string }
  /** 场地外面是殿宇和地面，还是悬空的云海 */
  outside: 'halls' | 'clouds'
  sky: { mode: 0 | 1 | 2; haze: V3; zenith: V3 }
  mountains: { near: V3; far: V3; height: number }
  /** 落叶的两种颜色和数量 */
  leaves: { a: V3; b: V3; n: number }
  motes: V3
  boss: { body: THREE.Color; /** 一阶段就有的裂纹亮度 */ crack: number }
}

export const LOOKS: [Look, Look, Look] = [
  {
    stone: [0.25, 0.25, 0.25],
    ground: { base: '#5b6664', road: '#a9b2b4', plaza: '#bac3c5', wet: 0 },
    sigil: { glow: [0.10, 0.80, 0.63], r: 15.4, tint: '#bcc5c7' },
    outside: 'halls',
    sky: { mode: 0, haze: [0.150, 0.225, 0.228], zenith: [0.012, 0.026, 0.040] },
    mountains: { near: [0.020, 0.042, 0.047], far: [0.075, 0.118, 0.126], height: 1 },
    leaves: { a: [0.15, 0.10, 0.035], b: [0.06, 0.12, 0.07], n: 90 },
    motes: [0.16, 0.62, 0.5],
    boss: { body: new THREE.Color(1, 1, 1), crack: 0 },
  },
  {
    stone: [0.2, 0.225, 0.27],
    ground: { base: '#8b98aa', road: '#98a4b4', plaza: '#a6b1c0', wet: 1 },
    sigil: { glow: [0.18, 0.38, 0.85], r: 15.4, tint: '#a4afc0' },
    outside: 'halls',
    sky: { mode: 1, haze: [0.092, 0.135, 0.190], zenith: [0.016, 0.026, 0.044] },
    mountains: { near: [0.014, 0.026, 0.040], far: [0.048, 0.076, 0.108], height: 1 },
    leaves: { a: [0.05, 0.10, 0.06], b: [0.08, 0.10, 0.04], n: 0 },
    motes: [0.16, 0.4, 0.7],
    // 青铜：把金色压成带铜绿的暗色，发光件不变，仍是代表危险的金
    boss: { body: new THREE.Color(0.4, 1.15, 7), crack: 0 },
  },
  {
    stone: [0.3, 0.27, 0.29],
    roof: [2.0, 1.25, 0.55], // 琉璃金瓦
    ground: { base: '#94899a', road: '#cbbfce', plaza: '#d6cad8', wet: 0 },
    sigil: { glow: [0.62, 0.60, 0.30], r: 22, tint: '#d2c7d4' },
    outside: 'clouds',
    sky: { mode: 2, haze: [0.440, 0.275, 0.255], zenith: [0.040, 0.036, 0.085] },
    mountains: { near: [0.070, 0.050, 0.078], far: [0.210, 0.140, 0.165], height: 0.62 },
    leaves: { a: [0.34, 0.17, 0.19], b: [0.26, 0.18, 0.10], n: 70 },
    motes: [0.55, 0.45, 0.2],
    // 玄铁包金，一阶段就透出熔金裂纹
    boss: { body: new THREE.Color(0.34, 0.36, 0.9), crack: 0.4 },
  },
]

export const v3 = (v: V3) => `vec3(${v.map((x) => x.toFixed(4)).join(', ')})`
