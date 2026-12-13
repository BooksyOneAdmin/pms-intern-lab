import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:4000",
      "/webhooks": "http://localhost:4000",
      "/mock": {
        target: "http://localhost:4100",
        rewrite: (path) => path.replace(/^\/mock/, ""),
      },
    },
  },
})
