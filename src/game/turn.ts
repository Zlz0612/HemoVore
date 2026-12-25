// 玩家转身：只管画面上的朝向。命中判定、冲刺和投射物仍然用 player.yaw，手感和数值不受影响
import { angleDiff, clamp, TAU } from './math'
import type { Player } from './world'

/** 临界阻尼弹簧：有起步也有收尾，不会一帧拧过去，也不会过冲。返回 [新角度, 新角速度] */
const out = [0, 0]
function spring(cur: number, vel: number, target: number, w: number, maxV: number, dt: number) {
  let d = angleDiff(cur, target)
  // 接近正背后时沿原来的方向继续转，免得左右来回抖
  if (Math.abs(d) > 2.6 && Math.abs(vel) > 1 && Math.sign(d) !== Math.sign(vel)) d += Math.sign(vel) * TAU
  const e = Math.exp(-w * dt), c = vel - w * d
  // 解析解：帧率高低结果一致
  let nd = (-d + c * dt) * e, v = (vel - w * c * dt) * e
  const step = nd + d, lim = maxV * dt
  if (Math.abs(step) > lim) { nd = -d + Math.sign(step) * lim; v = Math.sign(step) * maxV }
  out[0] = cur + d + nd; out[1] = v
  return out
}

/** 腿最多偏离上身多少，再多就改成倒着走 */
const MAX_SPLIT = 1.0
const wrap = (a: number) => angleDiff(0, a)

/** 每帧调用一次。hitIn：距离出手还有多少秒（没在出招时为 -1），出招转身要赶在出手前到位 */
export function updateTurn(p: Player, dt: number, hitIn: number) {
  if (dt <= 0) return
  const acting = p.atkActive || p.castT > 0 || p.novaT >= 0 || p.devourT >= 0
  // 上身：平时约 0.25 秒转到位，出招时更快
  const w = p.atkActive ? clamp(5 / Math.max(hitIn, 0.02), 38, 90) : acting ? 38 : 17
  spring(p.face, p.faceV, p.yaw, w, acting ? 80 : 15, dt)
  p.face = wrap(out[0]); p.faceV = out[1]

  // 腿：跑动时朝移动方向，后退时倒着走；站着时上身先转，转得多了再挪步跟上
  let target = p.hip
  p.gait = 1
  if (acting) target = p.face
  else if (p.moveSpd > 0.5) {
    let m = angleDiff(p.face, p.moveYaw)
    if (Math.abs(m) > (p.back ? 1.75 : 2.05)) { m = wrap(m + Math.PI); p.back = true } else p.back = false
    p.gait = p.back ? -1 : 1
    target = p.face + clamp(m, -MAX_SPLIT, MAX_SPLIT)
  } else {
    const d = Math.abs(angleDiff(p.hip, p.face))
    if (d > 0.7) p.stepping = true
    else if (d < 0.06) p.stepping = false
    if (p.stepping) target = p.face
  }
  spring(p.hip, p.hipV, target, acting ? 34 : 15, 40, dt)
  p.hip = wrap(out[0]); p.hipV = out[1]
  // 腰拧不过去的部分直接带着腿走
  const over = angleDiff(p.face, p.hip)
  if (Math.abs(over) > 1.15) p.hip = wrap(p.face + Math.sign(over) * 1.15)
  // 原地转身时的踏步幅度和步子
  const turn = p.moveSpd > 0.5 || acting ? 0 : Math.min(0.45, Math.abs(p.hipV) * 0.07)
  p.stepAmp += (turn - p.stepAmp) * (1 - Math.exp(-14 * dt))
  p.walk += p.stepAmp * dt * 14
  // 转弯时身体向内侧倾
  const lean = clamp(-p.faceV * 0.012, -0.13, 0.13) * (p.moveSpd > 0.5 ? 1 : 0.5)
  p.lean += (lean - p.lean) * (1 - Math.exp(-12 * dt))
}
