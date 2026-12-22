import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root:'src/coach/extension', base:'./', plugins:[react()],
  build:{outDir:'../../../dist/assets/java-coach',emptyOutDir:true}
});
