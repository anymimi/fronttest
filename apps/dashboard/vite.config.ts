import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiProxyTarget =
  process.env.VITE_DASHBOARD_API_TARGET ?? "http://127.0.0.1:4180";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4181,
    strictPort: true,
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4180,
    strictPort: true,
  },
});
