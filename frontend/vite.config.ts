import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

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
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
