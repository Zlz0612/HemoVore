import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' 让构建产物可以部署在任意子路径（GitHub Pages / 静态托管）
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
})
