import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import vinext from 'vinext';

export default defineConfig({
  environments: {
    rsc: { build: { sourcemap: true } },
    ssr: { build: { sourcemap: true } },
  },
  resolve: {
    conditions: ['cloudflare', 'workerd', 'module', 'browser'],
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
