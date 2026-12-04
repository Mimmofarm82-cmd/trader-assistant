import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // La porta deve restare 5173: è quella registrata come Callback URL presso CCP.
  server: { port: 5173, strictPort: true },
})
