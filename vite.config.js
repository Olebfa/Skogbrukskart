import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

export default defineConfig({
  // Relative stier, så appen virker under https://<bruker>.github.io/<repo>/
  base: './',
  define: {
    __VERSJON__: JSON.stringify(version),
  },
});
