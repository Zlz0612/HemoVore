// 流场寻路：以玩家为源点在 2m 网格上做 BFS，敌人沿距离梯度下降移动。
// 街区图里敌人能绕过楼栋与车辆，不会贴墙卡死。全部预分配，运行期零分配。
import { isWalkable, pointInObstacle } from './arena'

const CELL = 2
const EXT = 80
export const NAV_N = (EXT * 2) / CELL
const NN = NAV_N * NAV_N
const UNSEEN = 65535
const blocked = new Uint8Array(NN)
const dist = new Uint16Array(NN).fill(UNSEEN)
const queue = new Int32Array(NN)
let srcCell = -1
let timer = 0

const cellOf = (x: number, z: number) => {
  const i = Math.floor((x + EXT) / CELL), j = Math.floor((z + EXT) / CELL)
  if (i < 0 || j < 0 || i >= NAV_N || j >= NAV_N) return -1
  return j * NAV_N + i
}

/** 换关时重建阻挡网格 */
export function buildNav() {
  for (let j = 0; j < NAV_N; j++) for (let i = 0; i < NAV_N; i++) {
    const x = -EXT + (i + 0.5) * CELL, z = -EXT + (j + 0.5) * CELL
    blocked[j * NAV_N + i] = !isWalkable(x, z, 0.3) || pointInObstacle(x, z, 0.7) ? 1 : 0
  }
  srcCell = -1; timer = 0
}

export function updateNav(dt: number, px: number, pz: number) {
  timer -= dt
  let c = cellOf(px, pz)
  if (c < 0) return
  if (c === srcCell && timer > 0) return
  // 玩家贴着障碍时所在格可能被判阻挡：找最近的可走邻格作为源点
  if (blocked[c]) {
    let best = -1
    for (let r = 1; r < 4 && best < 0; r++) {
      for (let dj = -r; dj <= r && best < 0; dj++) for (let di = -r; di <= r; di++) {
        const n = c + dj * NAV_N + di
        if (n >= 0 && n < NN && !blocked[n]) { best = n; break }
      }
    }
    if (best < 0) return
    c = best
  }
  srcCell = c; timer = 0.25
  dist.fill(UNSEEN)
  let head = 0, tail = 0
  dist[c] = 0; queue[tail++] = c
  while (head < tail) {
    const cur = queue[head++]
    const d = dist[cur] + 1
    const i = cur % NAV_N
    if (i > 0) { const n = cur - 1; if (!blocked[n] && dist[n] === UNSEEN) { dist[n] = d; queue[tail++] = n } }
    if (i < NAV_N - 1) { const n = cur + 1; if (!blocked[n] && dist[n] === UNSEEN) { dist[n] = d; queue[tail++] = n } }
    if (cur >= NAV_N) { const n = cur - NAV_N; if (!blocked[n] && dist[n] === UNSEEN) { dist[n] = d; queue[tail++] = n } }
    if (cur < NN - NAV_N) { const n = cur + NAV_N; if (!blocked[n] && dist[n] === UNSEEN) { dist[n] = d; queue[tail++] = n } }
  }
}

/** 实体所在格到玩家的路径格数（不可达返回 -1） */
export function navDist(x: number, z: number) {
  const c = cellOf(x, z)
  if (c < 0 || dist[c] === UNSEEN) return -1
  return dist[c]
}

/** 沿流场下降方向；写入 out，返回是否有效 */
export function flowDir(x: number, z: number, out: { x: number; z: number }) {
  const c = cellOf(x, z)
  if (c < 0) return false
  const d0 = dist[c]
  if (d0 === UNSEEN || d0 === 0) return false
  const i = c % NAV_N
  const v = (n: number, ok: boolean) => (!ok || blocked[n] || dist[n] === UNSEEN ? d0 + 1.5 : dist[n])
  const L = v(c - 1, i > 0), R = v(c + 1, i < NAV_N - 1)
  const U = v(c - NAV_N, c >= NAV_N), D = v(c + NAV_N, c < NN - NAV_N)
  let gx = L - R, gz = U - D
  const l = Math.hypot(gx, gz)
  if (l < 1e-4) return false
  out.x = gx / l; out.z = gz / l
  return true
}
