// 在 Node 里用 three 的 FBXLoader 解析 FBX：拦截贴图加载，只记录内嵌图片的 blob URL
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { readFile } from 'node:fs/promises'
import { resolveObjectURL } from 'node:buffer'

THREE.TextureLoader.prototype.load = function (url) {
  const t = new THREE.Texture()
  t.userData.src = url
  return t
}
export async function loadFBX(path) {
  const buf = await readFile(path)
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  return new FBXLoader().parse(ab, '')
}
export async function textureBytes(tex) {
  const u = tex?.userData?.src
  if (!u) return null
  if (u.startsWith('blob:')) { const b = resolveObjectURL(u); return b ? Buffer.from(await b.arrayBuffer()) : null }
  return null
}
