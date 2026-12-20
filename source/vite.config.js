import { defineConfig } from "vite";

// GitHub Pages のサブフォルダでも動くように、相対パスで出力する
export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0 },
});
