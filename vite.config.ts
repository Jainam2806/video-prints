import { defineConfig } from 'vite';
// base './' so it deploys to GitHub Pages / Cloudflare Pages from any sub-path.
export default defineConfig({ base: './', build: { target: 'es2022' } });
