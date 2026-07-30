import { fileURLToPath } from 'node:url';

import wikiPackage from '../../package.json' with { type: 'json' };

const projectRootUrl = new URL('../../', import.meta.url);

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
