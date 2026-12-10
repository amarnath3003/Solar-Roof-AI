import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ["leaflet", "leaflet-draw"] },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          mapping: ["leaflet", "leaflet-draw"],
          geometry: [
            "@turf/difference",
            "@turf/buffer",
            "@turf/area",
            "@turf/boolean-intersects",
            "@turf/boolean-contains",
          ],
        },
      },
    },
  },
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
