import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages 子路径部署：base 用相对路径，本地与 <user>.github.io/<repo>/ 都能跑。
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    port: 4173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
  worker: {
    format: "es",
  },
});
