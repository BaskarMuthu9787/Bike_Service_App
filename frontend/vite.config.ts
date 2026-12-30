import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  server: {
    // Use 127.0.0.1 (not localhost) on Windows to avoid IPv6/proxy hangs
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        timeout: 15_000,
        proxyTimeout: 15_000,
      },
      "/media": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        timeout: 15_000,
        proxyTimeout: 15_000,
      },
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
    // Node's fetch needs absolute URLs; without this the page tests pass only with a local .env.
    env: { VITE_API_URL: "http://localhost:8000/api/v1" },
    exclude: ["**/node_modules/**", "**/e2e/**", "**/dist/**"],
  },
});
