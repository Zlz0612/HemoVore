import { createRoot } from 'react-dom/client'
import { Canvas } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Scene } from './render/Scene'
import { UI } from './ui/HUD'
import { bindInput } from './game/input'
import { devAPI, world } from './game/world'
import { input } from './game/input'
import { applyTheme } from './theme'
import './styles.css'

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
        dpr={[1, 1.5]}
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

createRoot(document.getElementById('root')!).render(<App />)
