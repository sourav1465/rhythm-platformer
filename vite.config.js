import { defineConfig } from 'vite';

// `base: './'` keeps the build portable: it works from a GitHub Pages project
// sub-path (https://user.github.io/rhythm-platformer/) and from the dev server
// alike, without having to hard-code the repository name.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: {
    port: 5173,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
