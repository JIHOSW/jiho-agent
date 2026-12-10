import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // npm run dev로 띄울 때 /api를 로컬 백엔드로 넘긴다
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
