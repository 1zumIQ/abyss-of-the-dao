import 'server-only';

import { cache } from 'react';
import { formatWikiTitle, WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { wikiCatalog } from '@/platform/catalog';
import { createShareLandingResolver } from '@daoyuan/sharing/server/landing';
import { defaultShareStore } from './share-store';

const landing = createShareLandingResolver({
  store: defaultShareStore,
  catalog: wikiCatalog,
  site: { name: WIKI_SITE_NAME, formatTitle: formatWikiTitle },
});

export const resolveCachedShortShareLanding = cache(async (shareId: string) => {
  return landing.resolveShortShareLanding(shareId);
});

export const resolveCachedDirectShareLanding = cache(async (query: string) => {
  return landing.resolveDirectShareLanding(new URLSearchParams(query));
});
