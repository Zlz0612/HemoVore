// 玩家：P2 先沿用 v1 的模型，只把血肉的红光、眼睛和身上的点光源换成青碧。
import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { Player as PlayerV1 } from '../v1/Player'
import { materialsOf } from './recolor'

export default function Player() {
  const root = useRef<THREE.Group>(null!)
  useLayoutEffect(() => {
    root.current.traverse((o) => { if (o instanceof THREE.PointLight) o.color.set('#4fe0c0') })
    for (const m of materialsOf(root.current)) {
      // 眼睛、炮口：纯发光
      if (m instanceof THREE.MeshBasicMaterial) m.color.setRGB(0.9, 5, 3.9)
      else if (m instanceof THREE.MeshStandardMaterial) {
        const e = m.emissive.getHexString()
        if (e === 'ff1022') { m.color.set('#17191f'); m.emissive.set('#2fe6c2') } // 身体
        else if (e === '200808') { m.color.set('#d9dccf'); m.emissive.set('#0a1f1c') } // 骨质部件
      }
    }
  }, [])
  return <group ref={root}><PlayerV1 /></group>
}
