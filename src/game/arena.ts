// 关卡场地：可行走区域（矩形并集）、出怪口、障碍物、主题。每关一张，开局时 setArena 切换。
import { clamp } from './math'
import { THEME } from '../theme'

export type Rect = [number, number, number, number] // x0, x1, z0, z1
export interface Region { r: Rect; kind: 'plaza' | 'road' }
/** 出怪口：大道尽头，(x,z) 为端点中心，(dx,dz) 指向场内，half 为半宽 */
export interface Gate { x: number; z: number; dx: number; dz: number; half: number }
export type ObstacleKind = 'car' | 'police' | 'barrier' | 'van' | 'container' | 'sandbag' | 'crate' | 'pylon' | 'core' | 'truck'
export interface Obstacle { x: number; z: number; hw: number; hd: number; rot: number; kind: ObstacleKind }

export interface ArenaTheme {
  facade: [string, string]; top: string; facadeScale: number
  plaza: string; plazaScale: number; road: string
  neon: boolean
  weather: 'none' | 'rain' | 'ash'
  /** Demo 模式的地面色调 */
  v1Plaza: string; v1Road: string
}
export interface ArenaDef {
  name: string
  regions: Region[]
  gates: Gate[]
  obstacles: Obstacle[]
  start: [number, number]
  bossAt: [number, number]
  theme: ArenaTheme
  seed: number
}

const H = (x: number, z: number, hw: number, hd: number, kind: ObstacleKind): Obstacle => ({ x, z, hw, hd, rot: 0, kind })

// ───────── 第一关：中央广场（放大） ─────────
const P1 = 50, A1 = 8, E1 = 70
const ARENA_PLAZA: ArenaDef = {
  name: THEME.levels[0].place,
  regions: [
    { r: [-P1, P1, -P1, P1], kind: 'plaza' },
    { r: [-A1, A1, -E1, E1], kind: 'road' },
    { r: [-E1, E1, -A1, A1], kind: 'road' },
  ],
  gates: [
    { x: 0, z: -E1, dx: 0, dz: 1, half: A1 }, { x: 0, z: E1, dx: 0, dz: -1, half: A1 },
    { x: -E1, z: 0, dx: 1, dz: 0, half: A1 }, { x: E1, z: 0, dx: -1, dz: 0, half: A1 },
  ],
  obstacles: [
    H(-27, -17, 1.1, 2.3, 'police'), H(-23, -20, 1.1, 2.3, 'car'),
    H(30, 22, 2.3, 1.1, 'police'), H(24, 31, 1.3, 2.8, 'van'),
    H(17, -34, 2.3, 1.1, 'car'), H(-34, 27, 1.1, 2.3, 'car'),
    H(36, 40, 2.3, 1.1, 'car'), H(-40, 14, 2.8, 1.3, 'van'),
    H(-12, 37, 2.0, 0.45, 'barrier'), H(12, 10, 0.45, 2.0, 'barrier'),
    H(-37, -37, 2.0, 0.45, 'barrier'), H(38, -15, 0.45, 2.0, 'barrier'),
    H(0, -30, 2.0, 0.45, 'barrier'), H(-20, 4, 0.45, 2.0, 'barrier'),
    H(40, -40, 1.1, 2.3, 'police'),
  ],
  start: [0, 0], bossAt: [0, -20],
  theme: {
    facade: ['concrete_tile_facade', 'brick_wall_006'], top: 'concrete_wall_003', facadeScale: 3.4,
    plaza: 'concrete_pavers_02', plazaScale: 4, road: 'asphalt_02', neon: true, weather: 'none',
    v1Plaza: '#d8d4de', v1Road: '#c4c4cc',
  },
  seed: 1337,
}

// ───────── 第二关：军管街区（井字街道 + 中央检查站） ─────────
const S2 = [-40, 0, 40], W2 = 8, E2 = 64, Y2 = 16
const ARENA_GRID: ArenaDef = {
  name: THEME.levels[1].place,
  regions: [
    ...S2.map((c): Region => ({ r: [c - W2, c + W2, -E2, E2], kind: 'road' })),
    ...S2.map((c): Region => ({ r: [-E2, E2, c - W2, c + W2], kind: 'road' })),
    { r: [-Y2, Y2, -Y2, Y2], kind: 'plaza' },
  ],
  gates: [
    ...S2.flatMap((c): Gate[] => [
      { x: c, z: -E2, dx: 0, dz: 1, half: W2 }, { x: c, z: E2, dx: 0, dz: -1, half: W2 },
      { x: -E2, z: c, dx: 1, dz: 0, half: W2 }, { x: E2, z: c, dx: -1, dz: 0, half: W2 },
    ]),
  ],
  obstacles: [
    // 检查站：沙袋工事
    H(-8, -9, 2.4, 0.5, 'sandbag'), H(8, 9, 2.4, 0.5, 'sandbag'), H(-9, 8, 0.5, 2.4, 'sandbag'), H(9, -8, 0.5, 2.4, 'sandbag'),
    // 街道上的集装箱与军车（保留通行宽度）
    H(4, 30, 1.3, 3, 'container'), H(-4, -30, 1.3, 3, 'container'),
    H(30, -4, 3, 1.3, 'container'), H(-30, 4, 3, 1.3, 'container'),
    H(43, -18, 1.3, 3, 'container'), H(-43, 18, 1.3, 3, 'container'),
    H(18, 43, 3, 1.3, 'container'), H(-18, -43, 3, 1.3, 'container'),
    H(-43, -50, 1.3, 3.2, 'truck'), H(44, 50, 1.3, 3.2, 'truck'), H(50, -43, 3.2, 1.3, 'truck'), H(-50, 44, 3.2, 1.3, 'truck'),
    H(0, 52, 2.0, 0.45, 'barrier'), H(52, 0, 0.45, 2.0, 'barrier'), H(-52, 0, 0.45, 2.0, 'barrier'), H(0, -52, 2.0, 0.45, 'barrier'),
    H(-38, -40, 0.45, 2.0, 'barrier'), H(40, 38, 2.0, 0.45, 'barrier'),
  ],
  start: [0, 0], bossAt: [0, -11],
  theme: {
    facade: ['brick_wall_006', 'concrete_wall_003'], top: 'concrete_wall_003', facadeScale: 3,
    plaza: 'concrete_pavement', plazaScale: 3, road: 'asphalt_02', neon: false, weather: 'rain',
    v1Plaza: '#b8bcc4', v1Road: '#a8acb4',
  },
  seed: 4242,
}

// ───────── 第三关：净化中枢（巨型金属广场 + 净化塔） ─────────
const P3 = 56, A3 = 7, E3 = 70
export const PYLONS: [number, number][] = [[-26, -26], [26, -26], [-26, 26], [26, 26]]
const ARENA_HUB: ArenaDef = {
  name: THEME.levels[2].place,
  regions: [
    { r: [-P3, P3, -P3, P3], kind: 'plaza' },
    { r: [-A3, A3, -E3, E3], kind: 'road' },
    { r: [-E3, E3, -A3, A3], kind: 'road' },
  ],
  gates: [
    { x: 0, z: -E3, dx: 0, dz: 1, half: A3 }, { x: 0, z: E3, dx: 0, dz: -1, half: A3 },
    { x: -E3, z: 0, dx: 1, dz: 0, half: A3 }, { x: E3, z: 0, dx: -1, dz: 0, half: A3 },
  ],
  obstacles: [
    H(0, 0, 3, 3, 'core'),
    ...PYLONS.map(([x, z]) => H(x, z, 1.5, 1.5, 'pylon')),
    H(-12, 42, 1.2, 1.2, 'crate'), H(-9.4, 42, 1.2, 1.2, 'crate'), H(12, -42, 1.2, 1.2, 'crate'), H(12, -39.4, 1.2, 1.2, 'crate'),
    H(42, 12, 1.2, 1.2, 'crate'), H(-42, -12, 1.2, 1.2, 'crate'), H(-42, -9.4, 1.2, 1.2, 'crate'),
    H(40, -38, 3, 1.3, 'container'), H(-40, 38, 3, 1.3, 'container'),
    H(-16, -14, 2.0, 0.45, 'barrier'), H(16, 14, 2.0, 0.45, 'barrier'), H(14, -16, 0.45, 2.0, 'barrier'), H(-14, 16, 0.45, 2.0, 'barrier'),
  ],
  start: [0, 14], bossAt: [0, -16],
  theme: {
    facade: ['metal_plate', 'concrete_wall_003'], top: 'metal_plate', facadeScale: 4,
    plaza: 'metal_plate', plazaScale: 3, road: 'concrete_pavement', neon: false, weather: 'ash',
    v1Plaza: '#9c8e92', v1Road: '#8a8088',
  },
  seed: 9001,
}

export const ARENAS = [ARENA_PLAZA, ARENA_GRID, ARENA_HUB]

/** 当前关卡的场地（模拟与渲染共用） */
export let ARENA: ArenaDef = ARENA_PLAZA
let REG: Rect[] = ARENA.regions.map((g) => g.r)
export function setArena(i: number) {
  ARENA = ARENAS[Math.max(0, Math.min(ARENAS.length - 1, i))]
  REG = ARENA.regions.map((g) => g.r)
}

/** 临时按指定场地算一段布局，算完立刻还原。选关页先换场景、开局才 setArena，那时 isWalkable 还指着上一关 */
export function withArena<T>(A: ArenaDef, f: () => T): T {
  const a = ARENA, r = REG
  ARENA = A; REG = A.regions.map((g) => g.r)
  try { return f() } finally { ARENA = a; REG = r }
}

export function isWalkable(x: number, z: number, margin = 0) {
  for (const [x0, x1, z0, z1] of REG) if (x >= x0 + margin && x <= x1 - margin && z >= z0 + margin && z <= z1 - margin) return true
  return false
}

/** 把圆形实体约束在可行走区域内，返回是否被修正（用于冲锋撞墙判定） */
export function clampWalkable(p: { x: number; z: number }, r: number): boolean {
  let bestD = Infinity, bx = p.x, bz = p.z
  for (const [x0, x1, z0, z1] of REG) {
    const cx = clamp(p.x, x0 + r, x1 - r)
    const cz = clamp(p.z, z0 + r, z1 - r)
    const d = (cx - p.x) ** 2 + (cz - p.z) ** 2
    if (d === 0) return false
    if (d < bestD) { bestD = d; bx = cx; bz = cz }
  }
  p.x = bx; p.z = bz
  return true
}

export function pushOutObstacles(p: { x: number; z: number }, r: number): boolean {
  let hit = false
  for (const o of ARENA.obstacles) {
    const cx = clamp(p.x, o.x - o.hw, o.x + o.hw)
    const cz = clamp(p.z, o.z - o.hd, o.z + o.hd)
    const dx = p.x - cx, dz = p.z - cz
    const d2 = dx * dx + dz * dz
    if (d2 < r * r) {
      hit = true
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2)
        p.x = cx + (dx / d) * r
        p.z = cz + (dz / d) * r
      } else {
        // 中心在盒内：沿最短轴推出
        const ox = o.hw + r - Math.abs(p.x - o.x)
        const oz = o.hd + r - Math.abs(p.z - o.z)
        if (ox < oz) p.x += Math.sign(p.x - o.x || 1) * ox
        else p.z += Math.sign(p.z - o.z || 1) * oz
      }
    }
  }
  return hit
}

export function pointInObstacle(x: number, z: number, pad = 0) {
  for (const o of ARENA.obstacles) if (Math.abs(x - o.x) < o.hw + pad && Math.abs(z - o.z) < o.hd + pad) return true
  return false
}

/** 两点间视线是否被建筑（不可行走区）遮挡；低矮障碍物不挡视线 */
export function losClear(x0: number, z0: number, x1: number, z1: number) {
  const d = Math.hypot(x1 - x0, z1 - z0)
  const n = Math.ceil(d / 1.5)
  for (let i = 1; i < n; i++) {
    const k = i / n
    if (!isWalkable(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k)) return false
  }
  return true
}

/** 两点间能否直线走过去：建筑和低矮障碍物都算阻挡（移动用；pad 为体型半径） */
export function pathClear(x0: number, z0: number, x1: number, z1: number, pad: number) {
  const d = Math.hypot(x1 - x0, z1 - z0)
  const n = Math.ceil(d / 1.5)
  for (let i = 1; i < n; i++) {
    const k = i / n, x = x0 + (x1 - x0) * k, z = z0 + (z1 - z0) * k
    if (!isWalkable(x, z) || pointInObstacle(x, z, pad)) return false
  }
  return true
}

/** 在广场类区域内随机取点（精英空降用） */
export function randomPlazaPoint(rand: (a: number, b: number) => number, out: { x: number; z: number }) {
  let plazas = ARENA.regions.filter((g) => g.kind === 'plaza')
  // 按面积加权；广场太小（街区图）时改为全部区域
  let total = 0
  for (const g of plazas) total += (g.r[1] - g.r[0]) * (g.r[3] - g.r[2])
  if (total < 2500) {
    plazas = ARENA.regions; total = 0
    for (const g of plazas) total += (g.r[1] - g.r[0]) * (g.r[3] - g.r[2])
  }
  let k = rand(0, total)
  for (const g of plazas) {
    const a = (g.r[1] - g.r[0]) * (g.r[3] - g.r[2])
    if (k <= a) { out.x = rand(g.r[0] + 5, g.r[1] - 5); out.z = rand(g.r[2] + 5, g.r[3] - 5); return out }
    k -= a
  }
  out.x = 0; out.z = 0
  return out
}
