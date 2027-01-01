import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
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
  plugins: [
    react(),
    tailwindcss(),
    // PWA: se puede instalar como app y la interfaz abre sin conexión con los últimos datos vistos.
    // Solo en la build de producción (en desarrollo no hay service worker).
    VitePWA({
      // La nueva versión se instala cuando el usuario lo acepta (UpdatePrompt), no a mitad de una tarea
      registerType: "prompt",
      // El panel lleva autenticación Basic: sin credenciales el navegador no podría leer el manifiesto
      useCredentials: true,
      includeAssets: ["favicon.ico", "favicon-96x96.png", "apple-touch-icon.png", "logo.png"],
      manifest: {
        name: "EDF Dashboard",
        short_name: "EDF Dashboard",
        description: "Panel de administración de dominios y servidor Plesk",
        lang: "es",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#080c16",
        theme_color: "#080c16",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Las rutas de la SPA abren sin conexión; la API nunca recibe index.html
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Datos de la API: siempre de la red; solo si la red falla, la última respuesta guardada (máx. 24 h).
            // /api/health y los logs no se guardan: no tiene sentido verlos antiguos. /api/logout va sin
            // service worker para que sea el navegador quien reciba el 401.
            urlPattern: ({ url, request, sameOrigin }) =>
              sameOrigin &&
              request.method === "GET" &&
              url.pathname.startsWith("/api/") &&
              url.pathname !== "/api/health" &&
              url.pathname !== "/api/logout" &&
              !url.pathname.startsWith("/api/server/logs"),
            handler: "NetworkFirst",
            options: {
              cacheName: "api",
              expiration: { maxEntries: 50, maxAgeSeconds: 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
              plugins: [
                {
                  // Marca lo que sale de la caché (la red falló): el cliente lo detecta y avisa (OfflineBanner)
                  cachedResponseWillBeUsed: async ({ cachedResponse }) => {
                    if (!cachedResponse) return cachedResponse;
                    const headers = new Headers(cachedResponse.headers);
                    headers.set("X-Served-From-Cache", "1");
                    return new Response(await cachedResponse.blob(), {
                      status: cachedResponse.status,
                      statusText: cachedResponse.statusText,
                      headers,
                    });
                  },
                },
              ],
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
