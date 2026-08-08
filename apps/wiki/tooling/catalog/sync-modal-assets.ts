import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { monorepoRoot } from '@daoyuan/catalog-data/paths';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';

import { WIKI_CATALOG_RESPONSE_MAX_BYTES } from '@/modules/catalog/client-data/domain';
import {
  getAllMaterializedModalCatalogAssets,
  getAllMaterializedModalRouteDescriptors,
  type MaterializedModalCatalogAsset,
} from '@/modules/catalog/client-data/server';

const modalAssetTargetRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/catalog-modal'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/catalog-modal'),
] as const;
const modalDescriptorTargetRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/modal-descriptor'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/modal-descriptor'),
] as const;

function targetPathForAsset(
  root: string,
  pathname: string,
  namespace: string,
  decodePathname: boolean,
): string {
  if (!pathname.startsWith(namespace)) {
    throw new Error(`Invalid modal Catalog asset path: ${pathname}`);
  }
  const encodedRelativePath = pathname.slice(namespace.length);
  let relativePath = encodedRelativePath;
  if (decodePathname) {
    try {
      relativePath = decodeURIComponent(encodedRelativePath);
    } catch {
      throw new Error(`Invalid encoded modal Catalog asset path: ${pathname}`);
    }
  }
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
  materializeAssets(assets, '/_daoyuan/catalog-modal/', targetRoots, false);
}

export function materializeModalRouteDescriptors(
  assets: readonly MaterializedModalCatalogAsset[],
  targetRoots: readonly string[] = modalDescriptorTargetRoots,
): void {
  materializeAssets(assets, '/_daoyuan/modal-descriptor/', targetRoots, true);
}

function materializeAssets(
  assets: readonly MaterializedModalCatalogAsset[],
  namespace: string,
  targetRoots: readonly string[],
  decodePathname: boolean,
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
      const targetPath = targetPathForAsset(
        targetRoot,
        asset.pathname,
        namespace,
        decodePathname,
      );
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, asset.body, 'utf8');
    }
  }
}

export async function syncModalCatalogAssets(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const provider = resolvePlatformProvider(environment, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  const [catalogAssets, descriptors] = await Promise.all([
    getAllMaterializedModalCatalogAssets(),
    provider === 'cloudflare'
      ? getAllMaterializedModalRouteDescriptors()
      : Promise.resolve([]),
  ]);
  materializeModalCatalogAssets(catalogAssets);
  if (provider === 'cloudflare') {
    materializeModalRouteDescriptors(descriptors);
  } else {
    for (const targetRoot of modalDescriptorTargetRoots) {
      fs.rmSync(targetRoot, { force: true, recursive: true });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await syncModalCatalogAssets();
}
