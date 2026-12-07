import { defineConfig } from 'vite';

// `base: './'` keeps the build portable: it works from a GitHub Pages project
// sub-path (https://user.github.io/rhythm-platformer/) and from the dev server
// alike, without having to hard-code the repository name.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js alone is ~600 kB minified; one warning is not a signal here.
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
