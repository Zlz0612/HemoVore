// 给 v1 的模型换颜色，不改 v1 的文件。P3 换成修仙模型后，这个文件和用到它的两个外壳就可以删掉。
import * as THREE from 'three'

/** 遍历一次场景节点，收集去重后的材质 */
export function materialsOf(root: THREE.Object3D) {
  const set = new Set<THREE.Material>()
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material
    if (Array.isArray(m)) m.forEach((x) => set.add(x))
    else if (m) set.add(m)
  })
  return [...set]
}
