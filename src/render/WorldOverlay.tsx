// 跟随 3D 位置的 DOM 元素（伤害数字 / 精英血条）：对象池 + 直接写 transform，不经过 React 渲染
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { world } from '../game/world'

const v = new THREE.Vector3()
const NUM_COLORS = ['#f3e6e6', '#ffb020', '#ff3040', '#40ff90']

export function WorldOverlay() {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const els = useRef<{ nums: HTMLDivElement[]; vals: number[]; bars: { root: HTMLDivElement; fill: HTMLDivElement; name: HTMLDivElement }[] } | null>(null)

  useEffect(() => {
    const host = document.getElementById('world-overlay')!
    const nums: HTMLDivElement[] = []
    const vals: number[] = []
    for (let i = 0; i < world.dmgNums.length; i++) {
      const d = document.createElement('div')
      d.className = 'dmg'
      d.style.display = 'none'
      host.appendChild(d)
      nums.push(d); vals.push(-1)
    }
    const bars = []
    for (let i = 0; i < 10; i++) {
      const root = document.createElement('div')
      root.className = 'ebar'
      root.style.display = 'none'
      const name = document.createElement('div'); name.className = 'ebar-name'
      const track = document.createElement('div'); track.className = 'ebar-track'
      const fill = document.createElement('div'); fill.className = 'ebar-fill'
      track.appendChild(fill); root.appendChild(name); root.appendChild(track); host.appendChild(root)
      bars.push({ root, fill, name })
    }
    els.current = { nums, vals, bars }
    return () => { host.innerHTML = '' }
  }, [])

  useFrame(() => {
    const E = els.current
    if (!E) return
    const W = size.width, H = size.height
    const proj = (x: number, y: number, z: number) => {
      v.set(x, y, z).project(camera)
      return v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2
    }
    world.dmgNums.forEach((d, i) => {
      const el = E.nums[i]
      if (d.t > 0.9 || world.phase === 'title') { if (el.style.display !== 'none') el.style.display = 'none'; return }
      if (!proj(d.x, d.y, d.z)) { el.style.display = 'none'; return }
      if (el.style.display === 'none') el.style.display = 'block'
      const val = d.kind === 3 ? d.v + 100000 : d.v
      if (E.vals[i] !== val || el.dataset.k !== String(d.kind)) {
        E.vals[i] = val
        el.dataset.k = String(d.kind)
        el.textContent = d.kind === 3 ? `+${d.v}` : String(d.v)
        el.style.color = NUM_COLORS[d.kind]
        el.style.fontSize = d.kind === 1 ? '30px' : d.kind === 2 ? '22px' : '19px'
      }
      const k = d.t / 0.9
      const pop = d.t < 0.08 ? 0.6 + (d.t / 0.08) * 0.9 : 1.5 - Math.min(0.5, (d.t - 0.08) * 3)
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H - k * 46
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(2)})`
      el.style.opacity = String(k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35)
    })
    let bi = 0
    for (const e of world.enemies) {
      if (!e.active || !e.def.elite || bi >= E.bars.length) continue
      const b = E.bars[bi++]
      if (!proj(e.x, e.y + 2.35 * e.def.scale, e.z)) { b.root.style.display = 'none'; continue }
      b.root.style.display = 'block'
      if (b.name.textContent !== e.def.name) b.name.textContent = e.def.name
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H
      b.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`
      const r = Math.max(0, e.hp / e.maxHp)
      b.fill.style.transform = `scaleX(${r.toFixed(3)})`
      b.root.classList.toggle('devourable', r <= 0.35 || (e.state === 'stun' && r <= 0.5))
      b.root.classList.toggle('stunned', e.state === 'stun')
    }
    for (; bi < E.bars.length; bi++) E.bars[bi].root.style.display = 'none'
  })
  return null
}
