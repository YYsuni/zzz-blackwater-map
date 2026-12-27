import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  base: "./",
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  plugins: [vue()],
  build: {
    outDir: "dist",
    target: ["es2022", "chrome105", "safari15"],
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
