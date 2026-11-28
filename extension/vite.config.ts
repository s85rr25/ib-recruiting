import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the side panel into dist/. manifest.json and background.js are copied from public/.
// Load dist/ in chrome://extensions with "Load unpacked".
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: "sidepanel.html" },
  },
});
