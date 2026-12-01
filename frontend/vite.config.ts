import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { "process.env": {} },
  server: { port: 5173, proxy: { "/api": "http://localhost:8040" } },
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(id)) return "react";
          if (/node_modules\/(@solana|@wallet-standard|bn\.js|bs58|buffer|rpc-websockets|superstruct)\//.test(id)) return "solana";
          return undefined;
        },
      },
    },
  },
});
