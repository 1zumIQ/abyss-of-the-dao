import { cloudflare } from '@cloudflare/vite-plugin';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import { cdnAdapter } from '@vinext/cloudflare/cache/cdn-adapter';
import { imagesOptimizer } from '@vinext/cloudflare/images/images-optimizer';
import { defineConfig } from 'vite';
import vinext from 'vinext';

import { cloudflareProviderAliases } from './tooling/platform/cloudflare-provider-aliases';

if (resolvePlatformProvider(process.env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER') !== 'cloudflare') {
  throw new Error('Wiki Cloudflare provider selection is required');
}

export default defineConfig({
  resolve: {
    alias: cloudflareProviderAliases,
    conditions: ['cloudflare', 'workerd', 'module', 'browser'],
  },
  plugins: [
    vinext({
      cache: {
        cdn: cdnAdapter(),
      },
      images: {
        optimizer: imagesOptimizer(),
      },
    }),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
