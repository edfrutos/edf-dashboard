import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  test: {
    projects: [
      {
        // Frontend: React + jsdom
        extends: false,
        plugins: [react()],
        resolve: {
          alias: {
            "@": path.resolve(import.meta.dirname, "./src"),
            // El plugin PWA no se carga aquí: su módulo virtual se sustituye por un mock
            "virtual:pwa-register/react": path.resolve(import.meta.dirname, "./src/test/mocks/pwaRegister.ts"),
          },
        },
        test: {
          name: "frontend",
          environment: "jsdom",
          globals: true,
          setupFiles: ["./src/test/setup.ts"],
          include: ["src/**/*.{test,spec}.{ts,tsx}"],
        },
      },
      {
        // Backend Express: Node, sin DOM ni el setup del frontend
        extends: false,
        test: {
          name: "server",
          environment: "node",
          include: ["server/**/*.test.js"],
        },
      },
    ],
  },
});
