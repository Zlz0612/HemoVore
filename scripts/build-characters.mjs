// Mixamo FBX → 游戏用角色包（public/chars/<name>.bin + .json + 贴图图集）
// - 合并角色的所有子网格，按骨骼名统一骨骼索引
// - meshoptimizer 减面
// - 所有动画按 30fps 烘焙成「骨骼矩阵纹理」（半精度），运行时 GPU 实例化蒙皮，几十个角色只需 1 次 draw call
// 用法：node scripts/build-characters.mjs [soldier|hunter|mutant ...]
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { loadFBX, textureBytes } from './_fbxnode.mjs'

const SRC = 'assets-src/mixamo'
const OUT = 'public/chars'
const FPS = 30

// 动画键 → 文件名；loop: 循环播放；root: 保留根骨骼水平位移（死亡类）
const CHARS = {
  soldier: {
    height: 1.85, keep: 0.42, slot: 1024,
    clips: {
      idle: ['Rifle Idle', 1], rifleRun: ['Rifle Run', 1], fire: ['Firing Rifle', 0], run: ['Run', 1], sprint: ['Fast Run', 1],
      punch: ['Zombie Punching', 0], combo: ['Punching Bag', 0], smash: ['Standing Melee Attack Downward', 0],
      hit: ['Hit Reaction', 0], stun: ['Stunned', 1], dizzy: ['Dizzy Idle', 1], fall: ['Falling', 1],
      die1: ['Dying', 0, 1], die2: ['Dying (1)', 0, 1], die3: ['Falling Back Death', 0, 1],
      dodgeL: ['Standing Dodge Left', 0], dodgeR: ['Standing Dodge Right', 0], dodgeB: ['Standing Dodge Backward', 0],
      throw: ['Throw', 0],
    },
  },
  hunter: {
    height: 1.9, keep: 0.5, slot: 1024,
    clips: {
      run: ['Slow Run', 1], sprint: ['Fast Run', 1], hit: ['Zombie Reaction Hit', 0], stun: ['Stunned', 1], fall: ['Falling', 1],
      die1: ['Dying', 0, 1], die3: ['Falling Back Death', 0, 1], dodgeL: ['Standing Dodge Left', 0], dodgeR: ['Standing Dodge Right', 0],
      throw: ['Throw', 0],
    },
  },
  mutant: {
    height: 2.0, keep: 0.6, slot: 2048,
    clips: {
      idle: ['Mutant Breathing Idle', 1], run: ['Mutant Run', 1], swipe: ['Mutant Swiping', 0], punch: ['Mutant Punch', 0],
      jump: ['Mutant Jump Attack', 0], roar: ['Mutant Roaring', 0], flex: ['Mutant Flexing Muscles', 0], die: ['Mutant Dying', 0, 1],
    },
  },
  // Boss「净化者 · 零号」：重甲角色，运行时放大约 3.4 倍
  boss: {
    height: 2.4, keep: 0.35, slot: 2048,
    clips: {
      walk: ['Mutant Walking', 1], idle: ['Mutant Breathing Idle', 1], slam: ['Standing Melee Attack Downward', 0],
      flex: ['Mutant Flexing Muscles', 0], roar: ['Mutant Roaring', 0], run: ['Mutant Run', 1],
      stun: ['Stunned', 1], kneel: ['Defeated|Kneeling Idle', 0, 0, 1],
    },
  },
}
const ATTACH = { hips: 'Hips', spine: 'Spine2', head: 'Head', handR: 'RightHand', handL: 'LeftHand', footR: 'RightFoot', footL: 'LeftFoot', foreR: 'RightForeArm', foreL: 'LeftForeArm' }

const strip = (n) => n.replace(/^mixamorig\d*:?/, '')

async function build(name) {
  const C = CHARS[name]
  const dir = join(SRC, name)
  // 第 4 项为 1 的片段可缺省：文件不存在就跳过，运行时用替代动作
  const keys = Object.keys(C.clips).filter((k) => {
    const ok = C.clips[k][0].split('|').some((n) => existsSync(join(dir, n + '.fbx')))
    if (!ok && C.clips[k][3]) { console.warn(`  跳过缺失的可选动画 ${k}（${C.clips[k][0]}）`); return false }
    return true
  })
  console.log(`\n[${name}] 读取 ${keys.length} 个动画`)
  const loaded = {}
  for (const k of keys) {
    const names = C.clips[k][0].split('|')
    const file = names.map((n) => join(dir, n + '.fbx')).find((f) => existsSync(f)) ?? join(dir, names[0] + '.fbx')
    loaded[k] = await loadFBX(file)
  }
  const ref = loaded[keys[0]]
  ref.updateMatrixWorld(true)

  // ── 统一骨骼表（按名）
  const meshes = []
  ref.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o) })
  const boneNames = [], boneInv = [], boneIdx = new Map()
  for (const m of meshes) m.skeleton.bones.forEach((b, i) => {
    const n = strip(b.name)
    if (!boneIdx.has(n)) { boneIdx.set(n, boneNames.length); boneNames.push(n); boneInv.push(m.skeleton.boneInverses[i].clone()) }
  })
  const boneObj = boneNames.map((n) => {
    let found = null
    ref.traverse((o) => { if (!found && o.isBone && strip(o.name) === n) found = o })
    return found
  })
  const B = boneNames.length
  console.log(`  网格 ${meshes.map((m) => m.name).join(', ')}；骨骼 ${B}`)

  // ── 贴图图集：每张不同的漫反射贴图占一格（横向排列）
  const slots = [] // { diff, nor, spec }
  const slotOf = (mat) => {
    const key = mat.map?.userData?.src ?? mat.name
    let i = slots.findIndex((s) => s.key === key)
    if (i < 0) { i = slots.length; slots.push({ key, mat }) }
    return i
  }

  // ── 合并几何（非索引），按材质分组换算图集 UV
  const P = [], N = [], U = [], SI = [], SW = []
  for (const m of meshes) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight
    const groups = g.groups.length ? g.groups : [{ start: 0, count: pos.count, materialIndex: 0 }]
    for (const gr of groups) {
      const slot = slotOf(mats[gr.materialIndex ?? 0])
      for (let v = gr.start; v < gr.start + gr.count; v++) {
        P.push(pos.getX(v), pos.getY(v), pos.getZ(v))
        N.push(nrm.getX(v), nrm.getY(v), nrm.getZ(v))
        let u0 = uv.getX(v), v0 = uv.getY(v)
        u0 = Math.min(Math.max(u0 - Math.floor(u0 === 1 ? 0 : u0), 0), 1)
        U.push(slot + u0, v0) // 先存「格号 + u」，统计完格数再除
        // 4 根影响骨骼重映射到统一骨骼表，并重新归一化权重
        const ws = [sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)]
        const is = [si.getX(v), si.getY(v), si.getZ(v), si.getW(v)].map((i) => boneIdx.get(strip(m.skeleton.bones[i].name)))
        const tot = ws.reduce((a, b) => a + b, 0) || 1
        for (let k = 0; k < 4; k++) { SI.push(is[k] ?? 0); SW.push(ws[k] / tot) }
      }
    }
  }
  const S = slots.length
  for (let i = 0; i < U.length; i += 2) U[i] /= S

  let geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2))
  geo.setAttribute('skinIndex', new THREE.Float32BufferAttribute(SI, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4))
  geo = mergeVertices(geo, 1e-4)
  const tris0 = geo.index.count / 3

  // ── 减面
  await MeshoptSimplifier.ready
  const posArr = geo.attributes.position.array
  const target = Math.floor((geo.index.count * C.keep) / 3) * 3
  const [idx] = MeshoptSimplifier.simplify(new Uint32Array(geo.index.array), posArr, 3, target, 0.01, ['LockBorder'])
  // 去掉未引用的顶点
  const remap = new Int32Array(geo.attributes.position.count).fill(-1)
  let vc = 0
  for (const i of idx) if (remap[i] < 0) remap[i] = vc++
  const pick = (attr, n) => {
    const out = new Float32Array(vc * n)
    for (let i = 0; i < remap.length; i++) if (remap[i] >= 0) for (let k = 0; k < n; k++) out[remap[i] * n + k] = attr.array[i * n + k]
    return out
  }
  const fPos = pick(geo.attributes.position, 3), fNrm = pick(geo.attributes.normal, 3), fUv = pick(geo.attributes.uv, 2)
  const fSi = pick(geo.attributes.skinIndex, 4), fSw = pick(geo.attributes.skinWeight, 4)
  const index = vc < 65536 ? new Uint16Array(idx.length) : new Uint32Array(idx.length)
  for (let i = 0; i < idx.length; i++) index[i] = remap[idx[i]]
  console.log(`  面数 ${tris0} → ${index.length / 3}，顶点 ${vc}，贴图格 ${S}`)

  // ── 尺寸归一化：绑定姿势下的身高 → 目标身高（米）
  let minY = Infinity, maxY = -Infinity
  for (let i = 1; i < fPos.length; i += 3) { minY = Math.min(minY, fPos[i]); maxY = Math.max(maxY, fPos[i]) }
  const scale = C.height / (maxY - minY)
  const SM = new THREE.Matrix4().makeScale(scale, scale, scale)

  // ── 烘焙动画
  const clipsMeta = {}
  const frames = []
  let total = 0
  const mixer = new THREE.AnimationMixer(ref)
  const M = new THREE.Matrix4()
  for (const k of keys) {
    const [file, loop, keepRoot] = C.clips[k]
    const src = loaded[k].animations.find((a) => a.duration > 0)
    const clip = src.clone()
    // 轨道名统一成 ref 里的骨骼名
    for (const t of clip.tracks) {
      const [node, prop] = t.name.split('.')
      const o = boneObj[boneIdx.get(strip(node))]
      if (o) t.name = `${o.name}.${prop}`
    }
    clip.tracks = clip.tracks.filter((t) => boneIdx.has(strip(t.name.split('.')[0])))
    // 去掉根骨骼水平位移（游戏逻辑自己控制移动）
    if (!keepRoot) {
      const hp = clip.tracks.find((t) => strip(t.name.split('.')[0]) === 'Hips' && t.name.endsWith('.position'))
      if (hp) { const v = hp.values; const x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0 } }
    }
    mixer.stopAllAction(); mixer.uncacheRoot(ref)
    const act = mixer.clipAction(clip)
    act.play()
    const n = Math.max(2, Math.round(clip.duration * FPS) + 1)
    for (let f = 0; f < n; f++) {
      mixer.setTime((f / (n - 1)) * clip.duration * 0.99999)
      ref.updateMatrixWorld(true)
      const rows = new Float32Array(B * 12)
      for (let b = 0; b < B; b++) {
        M.multiplyMatrices(boneObj[b].matrixWorld, boneInv[b]).premultiply(SM)
        const e = M.elements
        rows.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], b * 12)
      }
      frames.push(rows)
    }
    clipsMeta[k] = { start: total, frames: n, dur: +clip.duration.toFixed(4), loop: !!loop }
    total += n
  }
  console.log(`  动画 ${keys.length} 段，共 ${total} 帧`)
  const bake = new Uint16Array(total * B * 12)
  frames.forEach((r, f) => { for (let i = 0; i < r.length; i++) bake[f * B * 12 + i] = THREE.DataUtils.toHalfFloat(r[i]) })

  // ── 顶点量化：骨骼索引/权重 8 位
  const sIdx = new Uint8Array(fSi.length), sW = new Uint8Array(fSw.length)
  for (let i = 0; i < fSi.length; i += 4) {
    let rem = 255
    for (let k = 0; k < 4; k++) { sIdx[i + k] = fSi[i + k]; const w = k < 3 ? Math.round(fSw[i + k] * 255) : rem; sW[i + k] = Math.max(0, w); rem -= w }
  }

  // ── 写二进制
  const parts = { position: fPos, normal: fNrm, uv: fUv, skinIndex: sIdx, skinWeight: sW, index, bake }
  const layout = {}
  let off = 0
  for (const [k, a] of Object.entries(parts)) { off = (off + 3) & ~3; layout[k] = { offset: off, length: a.length, type: a.constructor.name }; off += a.byteLength }
  const bin = Buffer.alloc(off)
  for (const [k, a] of Object.entries(parts)) Buffer.from(a.buffer, a.byteOffset, a.byteLength).copy(bin, layout[k].offset)
  await mkdir(OUT, { recursive: true })
  await writeFile(join(OUT, `${name}.bin`), bin)

  // ── 贴图图集
  const W = C.slot
  const atlas = async (pick, fallback) => {
    const tiles = []
    for (let i = 0; i < S; i++) {
      const bytes = await textureBytes(pick(slots[i].mat))
      const img = bytes ? sharp(bytes).resize(W, W) : sharp({ create: { width: W, height: W, channels: 3, background: fallback } })
      tiles.push({ input: await img.png().toBuffer(), left: i * W, top: 0 })
    }
    return sharp({ create: { width: W * S, height: W, channels: 3, background: fallback } }).composite(tiles)
  }
  const tex = {}
  for (const [k, pickTex, bg, q] of [
    ['diff', (m) => m.map, '#808080', 82],
    ['nor', (m) => m.normalMap, '#8080ff', 90],
    ['spec', (m) => m.specularMap, '#404040', 80],
  ]) {
    const has = slots.some((s) => pickTex(s.mat))
    if (!has) continue
    const file = `${name}_${k}.webp`
    const info = await (await atlas(pickTex, bg)).webp({ quality: q }).toFile(join(OUT, file))
    tex[k] = file
    console.log(`  ${file} ${Math.round(info.size / 1024)}KB`)
  }

  // 挂点：骨骼索引 + 绑定姿势下的骨骼坐标系（米、单位缩放），运行时 帧矩阵 × attachBind = 骨骼当前坐标系
  const attach = {}, attachBind = {}
  for (const [k, n] of Object.entries(ATTACH)) if (boneIdx.has(n)) {
    const b = boneIdx.get(n)
    attach[k] = b
    attachBind[k] = boneInv[b].clone().invert().multiply(new THREE.Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale)).elements
  }
  const meta = { bones: B, frames: total, fps: FPS, height: C.height, clips: clipsMeta, layout, attach, attachBind, tex, boneNames }
  await writeFile(join(OUT, `${name}.json`), JSON.stringify(meta))
  console.log(`  ${name}.bin ${Math.round(bin.length / 1024)}KB`)
}

const want = process.argv.slice(2)
for (const n of want.length ? want : Object.keys(CHARS)) await build(n)
