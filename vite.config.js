import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// The PDF parser resolves these companion files by name at runtime. Emit
// versioned local copies from the exact npm package, including their licenses.
function pdfLocalAssets() {
  return {
    name: 'pdf-local-assets',
    apply: 'build',
    generateBundle() {
      const root = path.resolve(__dirname, 'node_modules/pdfjs-dist');
      const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
      const emit = file => this.emitFile({
        type: 'asset',
        fileName: `pdfjs/${version}/${file}`,
        source: readFileSync(path.join(root, file)),
      });
      emit('LICENSE');
      for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        for (const file of readdirSync(path.join(root, dir))) {
          // No PDF scripting sandbox is used by this static importer.
          if (!file.startsWith('quickjs-eval.')) emit(`${dir}/${file}`);
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfLocalAssets()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@utils': path.resolve(__dirname, './src/frontend/utils'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
