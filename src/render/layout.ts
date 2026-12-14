// 由场地定义（可行走矩形并集）程序化生成城市布景：楼栋、路缘、路灯、招牌、路面标线、封锁线。
// 写实版与 Demo 版共用同一份布局，只换材质。
import { isWalkable, pointInObstacle, type ArenaDef, type Gate, type Rect } from '../game/arena'

export interface Bld { x: number; z: number; w: number; d: number; h: number }
export interface Box { x: number; z: number; w: number; d: number }
export interface Sign { x: number; y: number; z: number; rot: number; k: number }
export interface Layout { buildings: Bld[]; curbs: Box[]; lamps: [number, number][]; signs: Sign[]; dashes: Box[]; plazas: Rect[]; gates: Gate[] }

export function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MARGIN = 1.6 // 楼栋离可行走区边缘的距离（人行道）
const E = 140

export function buildLayout(A: ArenaDef): Layout {
  const rnd = mulberry32(A.seed)
  const grow = A.regions.map((g): Rect => [g.r[0] - MARGIN, g.r[1] + MARGIN, g.r[2] - MARGIN, g.r[3] + MARGIN])
  const buildings: Bld[] = []
  const tall = A.theme.facade[0] === 'metal_plate' ? 1.35 : 1

  // 楼栋：从整张地图开始，沿可行走区边缘切开，留下完全在外面的块再随机细分
  const emit = (x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0, d = z1 - z0
    if (w < 3 || d < 3) return
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const far = Math.hypot(cx, cz)
    const h = (12 + rnd() * 26 + (far > 75 ? rnd() * 40 : 0) + (rnd() < 0.12 ? 35 : 0)) * tall
    buildings.push({ x: cx, z: cz, w: w - 0.6, d: d - 0.6, h })
  }
  const split = (x0: number, x1: number, z0: number, z1: number, depth: number) => {
    const w = x1 - x0, d = z1 - z0
    if ((w > 26 || d > 26) && depth < 9) {
      const gap = 2.2
      if (w >= d) { const m = x0 + w * (0.35 + rnd() * 0.3); split(x0, m - gap / 2, z0, z1, depth + 1); split(m + gap / 2, x1, z0, z1, depth + 1) }
      else { const m = z0 + d * (0.35 + rnd() * 0.3); split(x0, x1, z0, m - gap / 2, depth + 1); split(x0, x1, m + gap / 2, z1, depth + 1) }
      return
    }
    emit(x0, x1, z0, z1)
  }
  const place = (x0: number, x1: number, z0: number, z1: number) => {
    if (x1 - x0 < 3 || z1 - z0 < 3) return
    for (const [a0, a1, b0, b1] of grow) {
      if (a1 <= x0 || a0 >= x1 || b1 <= z0 || b0 >= z1) continue
      // 与该区域相交：沿区域边线切开
      if (a0 > x0) { place(x0, a0, z0, z1); place(a0, x1, z0, z1); return }
      if (a1 < x1) { place(x0, a1, z0, z1); place(a1, x1, z0, z1); return }
      if (b0 > z0) { place(x0, x1, z0, b0); place(x0, x1, b0, z1); return }
      if (b1 < z1) { place(x0, x1, z0, b1); place(x0, x1, b1, z1); return }
      return // 完全在区域内
    }
    split(x0, x1, z0, z1, 0)
  }
  place(-E, E, -E, E)

  const nearGate = (x: number, z: number) => A.gates.some((g) => Math.hypot(x - g.x, z - g.z) < g.half + 1.5)
  const inBuilding = (x: number, z: number) => buildings.find((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2)

  // 沿所有区域边缘走一遍：外侧不可走 = 墙边
  const curbs: Box[] = [], lamps: [number, number][] = [], signs: Sign[] = []
  let signK = 0
  for (const g of A.regions) {
    const [x0, x1, z0, z1] = g.r
    const edges: [number, number, number, number, number, number][] = [
      // 起点 x,z / 方向 ex,ez / 外法线 nx,nz
      [x0, z0, 1, 0, 0, -1], [x0, z1, 1, 0, 0, 1], [x0, z0, 0, 1, -1, 0], [x1, z0, 0, 1, 1, 0],
    ]
    for (const [sx, sz, ex, ez, nx, nz] of edges) {
      const len = ex ? x1 - x0 : z1 - z0
      let run = -1
      const flush = (end: number) => {
        if (run < 0) return
        const a = run, b = end, mid = (a + b) / 2
        curbs.push({ x: sx + ex * mid + nx * 0.8, z: sz + ez * mid + nz * 0.8, w: ex ? b - a : 1.6, d: ex ? 1.6 : b - a })
        run = -1
      }
      for (let t = 0; t <= len; t += 1) {
        const x = sx + ex * t, z = sz + ez * t
        const wall = !isWalkable(x + nx * 0.9, z + nz * 0.9) && !nearGate(x, z)
        if (wall) { if (run < 0) run = t } else flush(t)
        if (!wall) continue
        // 路灯：每 14m，放在内侧 1.5m
        if (Math.round(t) % 14 === 7) {
          const lx = x - nx * 1.5, lz = z - nz * 1.5
          if (!pointInObstacle(lx, lz, 1) && !lamps.some(([ax, az]) => Math.hypot(ax - lx, az - lz) < 6)) lamps.push([lx, lz])
        }
        // 招牌：每 13m，贴在楼栋外立面
        if (A.theme.neon && Math.round(t) % 13 === 3) {
          const b = inBuilding(x + nx * 2.6, z + nz * 2.6)
          if (b) {
            const fx = nx ? b.x - nx * (b.w / 2 + 0.06) : x, fz = nz ? b.z - nz * (b.d / 2 + 0.06) : z
            signs.push({ x: fx, y: 0, z: fz, rot: Math.atan2(-nx, -nz), k: signK++ })
          }
        }
      }
      flush(len)
    }
  }

  // 大道中线虚线（不进入广场）
  const plazas = A.regions.filter((g) => g.kind === 'plaza').map((g) => g.r)
  const inPlaza = (x: number, z: number) => plazas.some(([a, b, c, d]) => x > a - 1 && x < b + 1 && z > c - 1 && z < d + 1)
  const dashes: Box[] = []
  for (const g of A.regions) {
    if (g.kind !== 'road') continue
    const [x0, x1, z0, z1] = g.r
    const alongX = x1 - x0 > z1 - z0
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const [a, b] = alongX ? [x0, x1] : [z0, z1]
    for (let k = a + 3; k < b - 1; k += 6) {
      const x = alongX ? k : cx, z = alongX ? cz : k
      if (!inPlaza(x, z) && !pointInObstacle(x, z, 0.5)) dashes.push({ x, z, w: alongX ? 3 : 0.25, d: alongX ? 0.25 : 3 })
    }
  }
  return { buildings, curbs, lamps, signs, dashes, plazas, gates: A.gates }
}
