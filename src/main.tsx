import { createRoot } from 'react-dom/client'
import { Canvas } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Scene } from './render/Scene'
import { UI } from './ui/HUD'
import { bindInput } from './game/input'
import { devAPI, world } from './game/world'
import { input } from './game/input'
import { audio } from './game/audio'
import { THEME, applyTheme } from './theme'
import { TOUCH } from './device'
import './styles.css'
import './touch.css'

applyTheme()

function App() {
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (wrap.current) bindInput(wrap.current)
    // 调试接口（控制台）：__hemo.devAPI.skipWave()
    ;(window as unknown as { __hemo: unknown }).__hemo = { world, devAPI, input }
  }, [])
  return (
    <div className="app" ref={wrap}>
      <Canvas
        dpr={[1, TOUCH ? 2 : 1.5]}
        shadows
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
        camera={{ fov: 42, near: 0.5, far: 260, position: [40, 26, 40] }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping }}
      >
        <Scene />
      </Canvas>
      <div id="world-overlay" />
      <UI />
    </div>
  )
}

const mount = () => createRoot(document.getElementById('root')!).render(<App />)
// 主题自带样式、字体、音色时等它们就绪再显示，避免先闪一下原版界面；加载失败也照常进入
const warn = (e: unknown) => console.warn('[theme]', e)
if (THEME.load || THEME.sound) {
  Promise.all([
    THEME.load?.().catch(warn),
    THEME.sound?.().then((m) => { audio.kit = m.default }).catch(warn),
  ]).then(mount)
} else mount()
