import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const here = import.meta.dirname;
// Two pages: the app, and the player, which runs in a frame of its own because a Short and a film need the shots'
// code loaded for different sizes (remotion/src/size.ts).
export default defineConfig({
  root: path.join(here, "web"),
  plugins: [react(), tailwind()],
  resolve: {
    alias: { "@": path.join(here, "web", "src"), "@engine": path.join(here, "..", "remotion", "src") },
    // The shots come from remotion/, which has its own copies of these; there must be only one of each.
    dedupe: ["react", "react-dom", "remotion", "@remotion/transitions", "three"],
  },
  build: { outDir: path.join(here, "dist"), emptyOutDir: true, chunkSizeWarningLimit: 3000, rollupOptions: { input: { index: path.join(here, "web", "index.html"), player: path.join(here, "web", "player.html") } } },
});
