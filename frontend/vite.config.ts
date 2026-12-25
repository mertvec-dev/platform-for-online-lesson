import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-прокси держит REST и WebSocket на одном origin (localhost:5173),
// чтобы httponly-куки access_token и refresh_token работали автоматически
// без CORS-сюрпризов на localhost.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/ws': {
        target: 'ws://localhost:8000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
