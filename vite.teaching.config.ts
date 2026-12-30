import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// Same React components as the main app, lazy-loaded by non-React classrooms.
export default defineConfig({
  plugins:[react()], base:'./', publicDir:false,
  build:{
    outDir:'dist/teaching-tools', cssCodeSplit:false,
    rollupOptions:{
      input:'src/teachingWidget.tsx',
      preserveEntrySignatures:'strict',
      output:{entryFileNames:'widget.js',assetFileNames:'[name][extname]'}
    }
  }
});
