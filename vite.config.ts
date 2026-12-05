import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig({
  // Solo loopback: la API no lleva autenticación por defecto y este proxy la reenviaría.
  // Para acceso remoto usa el servidor unificado (npm run dev) con credenciales y TLS.
  server: {
    host: "127.0.0.1",
    port: 5173,
    hmr: {
      overlay: false,
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4080',
        changeOrigin: true,
      },
    },
  },
  // `vite preview` hereda host y proxy de `server`: lo dejamos en loopback y sin proxy a la API.
  preview: {
    host: "127.0.0.1",
    proxy: {},
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
