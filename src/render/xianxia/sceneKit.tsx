// 山门场景的公用件：载入 Blender 模型、分块实例化、布景材质。
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { applyCutaway } from '../materials'
import { makeCloth, type V3 } from './kit'

const NAMES = ['hall_roof', 'hall_column', 'hall_wall', 'gate', 'lantern', 'stone_lantern', 'banner', 'plaque', 'lion', 'censer', 'stele', 'railing'] as const
export type ModelName = (typeof NAMES)[number]
/** solid：实体和发光件合成一个几何体（color + aGlow，和 kit.ts 的材质配套）；face：贴 Canvas 文字的面，带 UV */
export interface Model { solid: THREE.BufferGeometry; face?: THREE.BufferGeometry }

/** 发光件的亮度。1.5 以上开始有辉光：灯笼要亮，窗纸和碑文只是微亮 */
const GLOW: Partial<Record<ModelName, number>> = { hall_wall: 1.0, gate: 2.2, lantern: 2.2, stone_lantern: 1.9, censer: 1.8, stele: 0.32 }

const urls = NAMES.map((n) => `${import.meta.env.BASE_URL}models/xianxia/${n}.glb`)
useLoader.preload(GLTFLoader, urls)

export function useModels(): Record<ModelName, Model> {
  const files = useLoader(GLTFLoader, urls)
  return useMemo(() => Object.fromEntries(files.map((f, i) => [NAMES[i], convert(f.scene, GLOW[NAMES[i]] ?? 1)])) as Record<ModelName, Model>, [files])
}

/** GLB 自带的材质不用（glow 的自发光是纯白的），只取几何体和顶点色 */
function convert(scene: THREE.Object3D, glow: number): Model {
  const solid: THREE.BufferGeometry[] = []
  let face: THREE.BufferGeometry | undefined
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const src = mesh.geometry, kind = (mesh.material as THREE.Material).name
    if (kind === 'face') { face = src; return }
    const n = src.attributes.position.count, c = src.attributes.color
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', src.attributes.position)
    g.setAttribute('normal', src.attributes.normal)
    const col = new Float32Array(n * 3)
    for (let k = 0; k < n; k++) { col[k * 3] = c.getX(k); col[k * 3 + 1] = c.getY(k); col[k * 3 + 2] = c.getZ(k) }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(kind === 'glow' ? glow : 0), 1))
    g.setIndex(src.index)
    solid.push(g)
  })
  return { solid: solid.length > 1 ? mergeGeometries(solid)! : solid[0], face }
}

/** 布景材质：顶点色，压暗到月夜的亮度。cut = 挡住玩家时镂空，高的东西都要开 */
export function makeStone(cut: boolean, body: V3) {
  const { m, u } = makeCloth({ roughness: 0.86, metalness: 0.02, rim: [0.012, 0.03, 0.03], rimPower: 3, ambient: 0.12 })
  u.body.value.setRGB(...body)
  return cut ? applyCutaway(m) : m
}

export const mat4 = (x: number, y: number, z: number, rot = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().makeRotationY(rot).scale(new THREE.Vector3(sx, sy, sz)).setPosition(x, y, z)

const CHUNK = 40
interface InstProps {
  geo: THREE.BufferGeometry; mat: THREE.Material; list: THREE.Matrix4[]
  colors?: THREE.Color[]
  /** 每个实例一个数，写进属性 aCell（选贴图里的第几格字） */
  cells?: number[]
  /** 按 CHUNK 米的网格分块：每块单独做视锥剔除，局内只画镜头附近的几块 */
  chunk?: boolean
  order?: number
}
/** 静态实例化网格。矩阵只写一次 */
export function Inst(p: InstProps) {
  const { list, chunk } = p
  const groups = useMemo(() => {
    if (!chunk) return [list.map((_, i) => i)]
    const by = new Map<string, number[]>()
    list.forEach((m, i) => {
      const k = `${Math.floor(m.elements[12] / CHUNK)},${Math.floor(m.elements[14] / CHUNK)}`
      by.get(k)?.push(i) ?? by.set(k, [i])
    })
    return [...by.values()]
  }, [list, chunk])
  return <>{groups.map((ids, i) => ids.length > 0 && <Block key={i} {...p} ids={ids} />)}</>
}
function Block({ geo, mat, list, colors, cells, ids, order }: InstProps & { ids: number[] }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  // aCell 是实例属性，要挂在几何体上；几何体各块共用，所以浅拷贝一份
  const g = useMemo(() => {
    if (!cells) return geo
    const c = new THREE.BufferGeometry()
    for (const [k, a] of Object.entries(geo.attributes)) c.setAttribute(k, a)
    c.setIndex(geo.index)
    c.setAttribute('aCell', new THREE.InstancedBufferAttribute(Float32Array.from(ids, (i) => cells[i]), 1))
    return c
  }, [geo, cells, ids])
  useLayoutEffect(() => {
    const m = ref.current
    ids.forEach((id, i) => { m.setMatrixAt(i, list[id]); if (colors) m.setColorAt(i, colors[id]) })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
  }, [ids, list, colors])
  return <instancedMesh ref={ref} args={[g, mat, ids.length]} renderOrder={order} />
}

/** 固定种子的画布贴图 */
export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
