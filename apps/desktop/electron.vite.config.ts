import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";
import { thirdParty } from "./scripts/third-party.ts";

const workspacePackages = ["@scriptorium/core", "@scriptorium/db", "@scriptorium/importer"];

/** Só na versão compilada: em desenvolvimento, o Vite precisa de script inline e WebSocket. */
const contentSecurityPolicy: Plugin = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: "default-src 'none'; script-src 'self'; style-src 'self'; worker-src 'self'; font-src 'self'; img-src 'self' data:",
      },
      injectTo: "head-prepend",
    },
  ],
};

const licenses = thirdParty(import.meta.dirname);

export default defineConfig({
  main: {
    plugins: [licenses],
    build: {
      externalizeDeps: { exclude: workspacePackages },
      // worker-process roda à parte, para um arquivo grande não travar a janela.
      rollupOptions: { input: { index: "src/main/index.ts", "worker-process": "src/main/worker-process.ts" } },
    },
  },
  preload: {
    plugins: [licenses],
    build: {
      // O preload roda em sandbox, que só aceita CommonJS.
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  // Sem arquivos embutidos em data:, que a política de segurança recusaria para fontes.
  renderer: { plugins: [react(), contentSecurityPolicy, licenses], build: { assetsInlineLimit: 0 } },
});
