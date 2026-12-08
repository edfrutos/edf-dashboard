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
          alias: { "@": path.resolve(import.meta.dirname, "./src") },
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
