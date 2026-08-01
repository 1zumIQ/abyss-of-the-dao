import fs from 'node:fs/promises';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import { normalizeRegisteredVersionKey } from '@daoyuan/catalog/versioning';

const CATALOG_SEARCH_ASSET = /^\/_daoyuan\/catalog-search\/(v[0-9]+)\/(manifest|(?:characters|lore|fortunes)\.(?:orama|legacy))\.json$/u;

async function fetchCatalogSearchAsset(input: RequestInfo | URL): Promise<Response> {
  const match = CATALOG_SEARCH_ASSET.exec(new URL(
    input instanceof Request ? input.url : String(input),
  ).pathname);
  const version = normalizeRegisteredVersionKey(match?.[1]);
  const resource = match?.[2];
  if (!version || !resource) return new Response(null, { status: 404 });

  try {
    const bytes = await fs.readFile(catalogDataPath(
      'generated',
      'catalog',
      version,
      'search',
      `${resource}.json`,
    ));
    return new Response(Uint8Array.from(bytes), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    if (
      error instanceof Error
      && 'code' in error
      && error.code === 'ENOENT'
    ) {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}

export const env = Object.freeze({
  ASSETS: Object.freeze({ fetch: fetchCatalogSearchAsset }),
});
