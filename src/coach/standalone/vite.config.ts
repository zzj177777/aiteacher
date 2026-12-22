import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root:'src/coach/standalone', base:'./', plugins:[react()],
  envDir:false,
  build:{outDir:'../../../dist/java-coach-standalone',emptyOutDir:true}
});
