// 把 assets-src/polyhaven 下的 2K 原始贴图压成 1K WebP，输出到 public/tex/
// 用法：node scripts/compress-textures.mjs
import { readdir, mkdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const SRC = 'assets-src/polyhaven'
const OUT = 'public/tex'
const SIZE = 1024

await mkdir(OUT, { recursive: true })
for (const f of await readdir(SRC)) {
  if (f.endsWith('.hdr')) {
    await copyFile(join(SRC, f), join(OUT, f.replace(/_1k\.hdr$/, '.hdr')))
    console.log('hdr', f)
    continue
  }
  const m = f.match(/^(.+)_(diff|nor_gl|arm)_2k\.jpg$/)
  if (!m) continue
  const [, name, kind] = m
  const short = kind === 'nor_gl' ? 'nor' : kind
  const out = join(OUT, `${name}_${short}.webp`)
  // 法线图对压缩伪影更敏感，质量给高一点
  const quality = kind === 'nor_gl' ? 90 : 80
  const info = await sharp(join(SRC, f)).resize(SIZE, SIZE).webp({ quality }).toFile(out)
  console.log(out, Math.round(info.size / 1024) + 'KB')
}
