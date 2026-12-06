import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  plugins: [react()],
  server: {
    open: "/popup.html",
  },
  build: {
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        details: resolve(__dirname, "details.html"),
        background: resolve(__dirname, "src/background/worker.ts"),
        content: resolve(__dirname, "src/content/detector.ts"),
      },
      output: {
        entryFileNames: "[name].js",
      },
    },
  },
});
