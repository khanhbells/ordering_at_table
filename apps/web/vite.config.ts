import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const webPort = Number(process.env.WEB_PORT) || 5173;
const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:3001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: webPort,
    proxy: {
      "/api": {
        target: apiTarget,
        // Preserve the browser's original Host header so Fastify's same-origin CSRF check
        // (`resolveRequestSameOrigin`) matches Chrome's Origin on localhost, 127.0.0.1, and LAN IPs.
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: true,
    port: Number(process.env.WEB_PORT) || 4173,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: false,
      },
    },
  },
});
