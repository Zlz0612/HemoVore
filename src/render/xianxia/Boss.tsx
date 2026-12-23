// 首领：P2 先沿用 v1 的模型，把青蓝色的光束和发光件换成镇魔金光，二阶段转赤金。
// 原来的青蓝色和玩家的灵力太像，会看不出光束是会伤人的。
import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { world } from '../../game/world'
import { Boss as BossV1 } from '../v1/Boss'
import { materialsOf } from './recolor'

// 最大分量为 1，只表示色相；亮度取自 v1
const GOLD = new THREE.Color(1, 0.48, 0.09)
const RED_GOLD = new THREE.Color(1, 0.2, 0.04)
const _t = new THREE.Color()

export default function Boss() {
  const root = useRef<THREE.Group>(null!)
  const mats = useRef<THREE.MeshBasicMaterial[]>([])
  useLayoutEffect(() => {
    // 光束芯是固定的纯白（6,6,6），保持不变
    mats.current = materialsOf(root.current).filter((m): m is THREE.MeshBasicMaterial => m instanceof THREE.MeshBasicMaterial && !(m.color.r === m.color.b && m.color.r > 5))
  }, [])
  // v1 在优先级 -1 里每帧写颜色；这里排在它后面，保留它算出的亮度（闪烁、眩晕变暗），只换色相
  useFrame(() => {
    const b = world.boss
    if (!b.active) return
    const to = b.phase === 2 || b.state === 'execute' ? RED_GOLD : GOLD
    for (const m of mats.current) {
      const k = Math.max(m.color.r, m.color.g, m.color.b) * 0.8
      m.color.copy(_t.copy(to).multiplyScalar(k))
    }
  }, -0.5)
  return <group ref={root}><BossV1 /></group>
}
