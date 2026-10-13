import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { cloudflare } from '@cloudflare/vite-plugin';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import { responseStoreAdapter } from '@vinext/cloudflare/cache/response-store-adapter';
import { defineConfig } from 'vite';
import vinext from 'vinext';

import { cloudflareProviderAliases } from './tooling/platform/cloudflare-provider-aliases';

const localCloudflareVariables = process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV === 'true'
  ? Object.fromEntries(Object.entries(parseEnv(
    readFileSync(new URL('./.env.cloudflare.preview', import.meta.url), 'utf8'),
  )).filter((entry): entry is [string, string] => (
    entry[0] !== 'CLOUDFLARE_ACCOUNT_ID' && entry[1] !== undefined
  )))
  : undefined;

if (resolvePlatformProvider(process.env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER') !== 'cloudflare') {
  throw new Error('Wiki Cloudflare provider selection is required');
}

export default defineConfig({
  server: {
    strictPort: true,
  },
  resolve: {
    alias: cloudflareProviderAliases,
    conditions: ['cloudflare', 'workerd', 'module', 'browser'],
  },
  plugins: [
    vinext({
      cache: responseStoreAdapter({ mode: 'self-contained' }),
    }),
    cloudflare({
      ...(localCloudflareVariables
        ? { config: { vars: localCloudflareVariables } }
        : {}),
      // Fixed per-zone inspector port so simultaneous zone dev servers
      // never race for the same free port fallback.
      inspectorPort: 9231,
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
