/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// `npm run dev:https` serves over self-signed HTTPS so a phone on the same LAN
// can open the dev server (getUserMedia requires a secure context everywhere
// except localhost). For real phone testing prefer the Vercel deploy.
export default defineConfig(({ mode }) => ({
  plugins: mode === "https" ? [basicSsl()] : [],
  build: {
    target: "es2022",
    sourcemap: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
}));
