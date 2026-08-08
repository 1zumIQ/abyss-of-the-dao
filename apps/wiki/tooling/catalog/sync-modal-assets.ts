import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { monorepoRoot } from '@daoyuan/catalog-data/paths';

import { WIKI_CATALOG_RESPONSE_MAX_BYTES } from '@/modules/catalog/client-data/domain';
import {
  getAllMaterializedModalCatalogAssets,
  type MaterializedModalCatalogAsset,
} from '@/modules/catalog/client-data/server';

const modalAssetTargetRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/catalog-modal'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/catalog-modal'),
] as const;

function targetPathForAsset(root: string, pathname: string): string {
  const namespace = '/_daoyuan/catalog-modal/';
  if (!pathname.startsWith(namespace)) {
    throw new Error(`Invalid modal Catalog asset path: ${pathname}`);
  }
  const relativePath = pathname.slice(namespace.length);
  const targetPath = path.resolve(root, relativePath);
  if (!targetPath.startsWith(`${path.resolve(root)}${path.sep}`)) {
    throw new Error(`Modal Catalog asset escaped its target root: ${pathname}`);
  }
  return targetPath;
}

export function materializeModalCatalogAssets(
  assets: readonly MaterializedModalCatalogAsset[],
  targetRoots: readonly string[] = modalAssetTargetRoots,
): void {
  const pathnames = new Set<string>();
  for (const asset of assets) {
    if (pathnames.has(asset.pathname)) {
      throw new Error(`Duplicate modal Catalog asset path: ${asset.pathname}`);
    }
    pathnames.add(asset.pathname);
    if (Buffer.byteLength(asset.body, 'utf8') > WIKI_CATALOG_RESPONSE_MAX_BYTES) {
      throw new Error(`Modal Catalog asset exceeds the browser response budget: ${asset.pathname}`);
    }
    JSON.parse(asset.body) as unknown;
  }

  for (const targetRoot of targetRoots) {
    fs.rmSync(targetRoot, { force: true, recursive: true });
    for (const asset of assets) {
      const targetPath = targetPathForAsset(targetRoot, asset.pathname);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, asset.body, 'utf8');
    }
  }
}

export async function syncModalCatalogAssets(): Promise<void> {
  materializeModalCatalogAssets(await getAllMaterializedModalCatalogAssets());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await syncModalCatalogAssets();
}
