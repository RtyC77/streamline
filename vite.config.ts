import { defineConfig, loadEnv } from "vite";
import { cwd } from "node:process";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { validatePublicEnvironment } from "./scripts/environment";
export default defineConfig(({ mode }) => {
  validatePublicEnvironment(loadEnv(mode, cwd(), "VITE_"));
  return {
    plugins: [react()],
    build: {
      sourcemap: false,
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL("./index.html", import.meta.url)),
          notFound: fileURLToPath(new URL("./404.html", import.meta.url)),
        },
      },
    },
  };
});
