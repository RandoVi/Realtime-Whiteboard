import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts:
      true,
    proxy: {
      "/socket.io": {
        target: process.env.BACKEND_PROXY_TARGET ?? "http://localhost:3000",
        ws: true,
      },
    },
  },
  resolve: {
  alias: {
    "@common": fileURLToPath(new URL("../common/src", import.meta.url)),
  },
},
})
