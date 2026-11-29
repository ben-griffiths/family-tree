import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/family-tree/',
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 800,
  },
})
