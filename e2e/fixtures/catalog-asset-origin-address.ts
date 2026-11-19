/**
 * Where the browser suite's catalog asset origin listens. The Playwright
 * config points the Wiki at it and specs that hold or inspect image requests
 * match it; `catalog-asset-origin.ts` serves it.
 */
export const CATALOG_ASSET_ORIGIN_PORT = 3190;
export const catalogAssetOrigin = `http://127.0.0.1:${CATALOG_ASSET_ORIGIN_PORT}`;
/** Answers once the catalog is indexed; Playwright waits on it before starting the Wiki. */
export const CATALOG_ASSET_ORIGIN_READY_PATH = '/__ready';
