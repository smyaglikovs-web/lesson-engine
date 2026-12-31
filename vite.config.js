import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { MISAKI_DATA,KOKORO_STATIC,LOCAL_TTS_ROOT } from './src/frontend/utils/kokoroPermissiveAssets.js';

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

function kokoroPermissiveAssets(){
  return {name:'kokoro-permissive-assets',apply:'build',generateBundle(){
    const root=LOCAL_TTS_ROOT.slice(1),misaki=path.resolve(__dirname,'node_modules/misaki-js');
    for (const [file,expected] of Object.entries(MISAKI_DATA)) {
      const source=readFileSync(path.join(misaki,'data',file));
      if(source.byteLength!==expected.bytes||createHash('sha256').update(source).digest('hex')!==expected.sha256)throw new Error(`Unexpected pinned misaki asset: ${file}`);
      this.emitFile({type:'asset',fileName:root+'misaki/'+file,source});
    }
    for (const [file,expected] of Object.entries(KOKORO_STATIC)){
      const source=readFileSync(path.resolve(__dirname,'public',root,file));
      if(source.byteLength!==expected.bytes||createHash('sha256').update(source).digest('hex')!==expected.sha256)throw new Error(`Unexpected pinned Kokoro asset: ${file}`);
    }
    for(const file of ['LICENSE','NOTICE','THIRD_PARTY_NOTICES.md','licenses/spacy.txt'])this.emitFile({type:'asset',fileName:root+'misaki/'+file,source:readFileSync(path.join(misaki,file))});
    // Preserve all supplied permissive notices for the direct ORT JS dependency set, even if tree-shaken.
    for(const pkg of ['long','platform','protobufjs','flatbuffers','guid-typescript','onnxruntime-common','onnxruntime-web','@protobufjs/aspromise','@protobufjs/base64','@protobufjs/codegen','@protobufjs/eventemitter','@protobufjs/fetch','@protobufjs/float','@protobufjs/path','@protobufjs/pool','@protobufjs/utf8']){
      const dir=path.resolve(__dirname,'node_modules',pkg),meta=JSON.parse(readFileSync(path.join(dir,'package.json'),'utf8'));
      const prefix=root+'ort-notices/npm/'+pkg.replaceAll('/','__')+'/';
      this.emitFile({type:'asset',fileName:prefix+'package-license.json',source:JSON.stringify({name:meta.name,version:meta.version,license:meta.license,repository:meta.repository||null},null,2)});
      for(const file of readdirSync(dir).filter(name=>/^licen[cs]e(?:\..+)?$/i.test(name)))this.emitFile({type:'asset',fileName:prefix+file,source:readFileSync(path.join(dir,file))});
    }
    const ort=path.resolve(__dirname,'node_modules/onnxruntime-web/dist');
    for(const file of ['ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs']) this.emitFile({type:'asset',fileName:root+'ort/'+file,source:readFileSync(path.join(ort,file))});
  }};
}

export default defineConfig({
  plugins: [react(), pdfLocalAssets(),kokoroPermissiveAssets()],
  worker: {format:'es'},
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@utils': path.resolve(__dirname, './src/frontend/utils'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Several shared Paper Studio selectors intentionally participate in one
    // cascade. Keep CSS order deterministic across lazy view transitions.
    cssCodeSplit: false,
  },
});
