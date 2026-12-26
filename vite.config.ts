import { defineConfig } from 'vite';

// 素の Vite 構成: index.html をエントリにビルドし、public/ の manifest.json と
// background.js をそのまま dist/ へコピーする。
// @crxjs/vite-plugin は使わない（理由は README.md 参照）。
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
