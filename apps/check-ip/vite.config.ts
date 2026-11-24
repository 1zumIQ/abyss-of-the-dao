import { cloudflare } from '@cloudflare/vite-plugin';
import { developmentInspectorPort } from '@daoyuan/config/development-ports';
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
      // Fixed per-zone inspector port so simultaneous zone dev servers
      // never race for the same free port fallback.
      inspectorPort: developmentInspectorPort('check-ip', process.env),
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
