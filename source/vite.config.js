import { defineConfig } from "vite";

// GitHub Pages のサブフォルダでも動くように、相対パスで出力する。
// Worker は、同じサイトの別ページ（melody-sample など）からも呼べるように、ファイル名を固定する。
export default defineConfig({
  base: "./",
  worker: {
    format: "es",
    rollupOptions: { output: { entryFileNames: "assets/tts.worker.js" } },
  },
  build: { target: "es2022", assetsInlineLimit: 0 },
});
