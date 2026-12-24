// 触屏瞄准：拖动攻击键时按拖动方向；否则锁定最近的敌人；附近没人就朝移动方向。只决定瞄准点，不改伤害和范围
import { input } from './input'
import { world } from './world'

const RANGE = 20
/** 换目标要近出这么多才换，避免两个敌人之间来回跳 */
const STICKY = 1.5
let dirX = 0, dirZ = -1
let locked = -1 // 敌人 id；-2 = 首领

export function touchAim() {
  const p = world.player
  const ax = input.aimX || input.moveX, az = input.aimZ || input.moveZ
  const l = Math.hypot(ax, az)
  if (l > 0) { dirX = ax / l; dirZ = az / l }
  if (!input.aimX && !input.aimZ) {
    let best = -1, bd = RANGE, bx = 0, bz = 0
    const consider = (id: number, x: number, z: number, r: number) => {
      const d = Math.hypot(x - p.x, z - p.z) - r - (id === locked ? STICKY : 0)
      if (d < bd) { bd = d; best = id; bx = x; bz = z }
    }
    for (const e of world.enemies) if (e.active && e.state !== 'drop' && e.state !== 'grabbed') consider(e.id, e.x, e.z, e.def.radius)
    const b = world.boss
    if (b.active && b.state !== 'intro' && b.state !== 'devoured') consider(-2, b.x, b.z, b.radius)
    locked = best
    if (best !== -1) { world.aimX = bx; world.aimZ = bz; return }
  }
  world.aimX = p.x + dirX * 6; world.aimZ = p.z + dirZ * 6
}
