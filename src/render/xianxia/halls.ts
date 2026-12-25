// 由 layout.ts 的楼栋占地算出每栋殿宇的部件矩阵。占地不变，只换样子：
// 石台基、朱柱、灰墙窗格、歇山顶；进深大的做重檐。只在这里决定高度（近处 8–16 米），不改布局数据。
import * as THREE from 'three'
import { isWalkable, type ArenaDef } from '../../game/arena'
import { mulberry32, type Bld, type Layout } from '../layout'
import type { Look } from './looks'
import { mat4 } from './sceneKit'

/** 离可行走区多远以内盖殿宇，更远的交给山影 */
const NEAR = 24
/** 山道尽头留给山门和石阶的半宽 */
const LANE = 10.2
/** 台基高。各栋一致，墙脚能连成一条线 */
export const PODIUM = 0.9
const WALL = 0.405 // 墙线占占地的比例，要在屋檐平底（±0.415）以内

export interface Eave { x: number; y: number; z: number; rot: number }
export interface HallParts {
  roofs: THREE.Matrix4[]; walls: THREE.Matrix4[]; columns: THREE.Matrix4[]; lanterns: THREE.Matrix4[]
  boxes: THREE.Matrix4[]; boxColors: THREE.Color[]
  /** 正对广场或山道的檐口中点，挂匾额 */
  fronts: Eave[]
}

const C = { podium: new THREE.Color('#5d6c6e'), lip: new THREE.Color('#8a9998'), core: new THREE.Color('#7f8a88'), step: new THREE.Color('#728082'), rail: new THREE.Color('#54636a') }

const gap = (b: Bld, A: ArenaDef) => Math.min(...A.regions.map(({ r: [x0, x1, z0, z1] }) =>
  Math.hypot(Math.max(x0 - (b.x + b.w / 2), 0, b.x - b.w / 2 - x1), Math.max(z0 - (b.z + b.d / 2), 0, b.z - b.d / 2 - z1))))

/** 山门后面的山道：把伸进来的占地切掉，留下较大的一边 */
function clearLane(b: Bld, A: ArenaDef): Bld | null {
  let { x, z, w, d } = b
  for (const g of A.gates) {
    if (g.dz !== 0) {
      const o = x - g.x
      if (Math.sign(z) !== Math.sign(g.z) || Math.abs(z) + d / 2 < Math.abs(g.z) || Math.abs(o) - w / 2 >= LANE) continue
      const out = Math.abs(o) + w / 2 // 离山道中线最远的一边
      if (out - LANE < 6) return null
      w = out - LANE; x = g.x + Math.sign(o || 1) * (LANE + w / 2)
    } else {
      const o = z - g.z
      if (Math.sign(x) !== Math.sign(g.x) || Math.abs(x) + w / 2 < Math.abs(g.x) || Math.abs(o) - d / 2 >= LANE) continue
      const out = Math.abs(o) + d / 2
      if (out - LANE < 6) return null
      d = out - LANE; z = g.z + Math.sign(o || 1) * (LANE + d / 2)
    }
  }
  return { ...b, x, z, w, d }
}

export function buildHalls(A: ArenaDef, L: Layout, outside: Look['outside']): HallParts {
  const rnd = mulberry32(A.seed + 7)
  const P: HallParts = { roofs: [], walls: [], columns: [], lanterns: [], boxes: [], boxColors: [], fronts: [] }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: THREE.Color, rot = 0) => { P.boxes.push(mat4(x, y, z, rot, w, h, d)); P.boxColors.push(c) }

  /** 一层殿身：四面按开间铺墙，转角和开间之间立柱。背对场地的墙看不到，只留墙心 */
  const storey = (b: Bld, base: number, h: number, k: number, first: boolean, detail: boolean) => {
    const hw = b.w * WALL * k, hd = b.d * WALL * k
    box(b.x, base, b.z, hw * 2 - 0.1, h, hd * 2 - 0.1, C.core)
    const far = Math.hypot(b.x, b.z)
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const half = nx ? hd : hw, out = nx ? hw : hd, edge = nx ? b.w / 2 : b.d / 2
      const cx = b.x + nx * out, cz = b.z + nz * out
      const faces = -(cx * nx + cz * nz) > far * 0.3 // 朝向场地中央
      const beside = isWalkable(b.x + nx * (edge + 6), b.z + nz * (edge + 6)) // 紧挨着场地
      if (!faces && !beside) continue
      const n = Math.max(1, Math.round((half * 2) / 4.3)), bay = (half * 2) / n, rot = Math.atan2(nx, nz)
      for (let i = 0; i <= n; i++) {
        const t = -half + i * bay
        if (detail) P.columns.push(mat4(cx + (nx ? nx * 0.12 : t), base, cz + (nz ? nz * 0.12 : t), 0, 0.95, h, 0.95))
        if (i < n) P.walls.push(mat4(cx + (nx ? 0 : t + bay / 2), base, cz + (nz ? 0 : t + bay / 2), rot, bay, h, 2.6))
      }
      if (!first || !beside) continue
      const ex = b.x + nx * (edge - 0.35), ez = b.z + nz * (edge - 0.35)
      P.fronts.push({ x: ex, y: base + h, z: ez, rot })
      // 宫灯挂在檐下，隔一间一盏，避开正中的匾额
      for (let i = 0; i <= n; i++) {
        const t = -half + i * bay
        if (Math.abs(t) < 2.2 || i % 2) continue
        P.lanterns.push(mat4(nx ? ex : b.x + t, base + h - 1.25, nz ? ez : b.z + t, rnd() * 6, 1.05, 1.05, 1.05))
      }
    }
  }
  const roof = (b: Bld, y: number, k: number, h: number) => {
    const w = b.w * k, d = b.d * k
    P.roofs.push(w >= d ? mat4(b.x, y, b.z, 0, w, h, d) : mat4(b.x, y, b.z, Math.PI / 2, d, h, w))
  }
  const hall = (b: Bld, ground: number, detail: boolean, tiers?: number) => {
    const D = Math.min(b.w, b.d), base = ground + PODIUM
    box(b.x, ground > 0 ? 0 : -0.2, b.z, b.w, base - 0.16 + (ground > 0 ? 0 : 0.2), b.d, C.podium)
    box(b.x, base - 0.18, b.z, b.w + 0.24, 0.18, b.d + 0.24, C.lip)
    const h = 4.1 + rnd() * 0.7
    storey(b, base, h, 1, true, detail)
    if ((tiers ?? (D > 14.5 ? 2 : 1)) === 2) {
      roof(b, base + h, 1, 3.5)
      const up = base + h + 0.3
      storey(b, up, 3.6, 0.62, false, detail)
      roof(b, up + 3.6, 0.74, Math.min(16 - (up + 3.6 - ground), D * 0.74 * (0.4 + rnd() * 0.06))) // 连台基不超过 16 米
    } else roof(b, base + h, 1, Math.min(7, D * (0.4 + rnd() * 0.07)))
  }

  if (outside === 'halls') for (const raw of L.buildings) {
    if (gap(raw, A) > NEAR) continue
    const b = clearLane(raw, A)
    if (b) hall(b, 0, gap(b, A) < 6)
  }

  // 山门后面：石阶上山，尽头一座大殿。门很多的坊巷里，只有正对中央的四座门后面盖殿
  for (const g of A.gates) {
    const rot = Math.atan2(g.dx, g.dz), ox = -g.dx, oz = -g.dz
    // 石门槛横在两根门柱之间、出怪点外侧：玩家看得出这里是边界
    box(g.x + ox * 1.2, 0, g.z + oz * 1.2, 17.2, 0.42, 0.6, C.lip, rot)
    const N = 20, run = 0.8, rise = 0.32
    for (let i = 0; i < N; i++) { const s = 3.2 + i * run; box(g.x + ox * (s + (N * run - i * run) / 2), i * rise, g.z + oz * (s + (N * run - i * run) / 2), 15, rise, N * run - i * run, i % 5 === 4 ? C.lip : C.step, rot) }
    for (const side of [-1, 1]) { // 石阶两侧的垂带
      const px = g.dz ? side * 8.2 : 0, pz = g.dx ? side * 8.2 : 0
      for (let i = 0; i < 5; i++) { const s = 3 + (i + 0.5) * 3.3; box(g.x + ox * s + px, 0, g.z + oz * s + pz, 1.3, 0.9 + i * 1.36 + 0.7, 3.2, C.rail, rot) }
    }
    if (g.x && g.z) continue
    const s = 3.2 + N * run + 11
    hall({ x: g.x + ox * s, z: g.z + oz * s, w: g.dz ? 30 : 20, d: g.dz ? 20 : 30, h: 0 }, N * rise - PODIUM + 0.2, true, 2)
  }
  return P
}
