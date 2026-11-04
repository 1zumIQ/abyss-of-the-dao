import { fileURLToPath } from 'node:url';

import wikiPackage from '../../../package.json' with { type: 'json' };

const projectRootUrl = new URL('../../../', import.meta.url);

// Vite environments may refine their own condition lists. Exact aliases make
// the build-time provider choice invariant across every environment, and they
// are the only provider-selection mechanism under Vitest (no conditions).
export const cloudflareProviderAliases = Object.freeze(Object.fromEntries(
  Object.entries(wikiPackage.imports).flatMap(([specifier, target]) => {
    if (
      !specifier.startsWith('#wiki/provider/')
      || typeof target !== 'object'
      || target === null
      || !('cloudflare' in target)
      || typeof target.cloudflare !== 'string'
    ) return [];
    return [[
      specifier,
      fileURLToPath(new URL(target.cloudflare, projectRootUrl)),
    ]];
  }),
));
