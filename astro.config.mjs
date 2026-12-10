import { defineConfig } from 'astro/config';
import yaml from '@rollup/plugin-yaml';

// The site's public address. On GitHub the deploy workflow sets SITE to
// https://<your-username>.github.io automatically; this fallback is only
// used for local builds.
export default defineConfig({
  site: process.env.SITE || 'https://example.github.io',
  devToolbar: { enabled: false },
  vite: {
    plugins: [yaml()],
  },
});
