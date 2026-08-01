import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

const sourcePath = path.join(catalogDataPackageRoot, 'generated/public/applause-character-registry.json');
const targetPath = path.join(monorepoRoot, 'apps/wiki/public/applause-character-registry.json');
const searchAssetSourceRoot = path.join(catalogDataPackageRoot, 'generated/catalog');
const searchAssetTargetRoots = [
  path.join(monorepoRoot, 'apps/wiki/public/_daoyuan/catalog-search'),
  path.join(monorepoRoot, 'apps/wiki/dist/client/_daoyuan/catalog-search'),
] as const;
const materializeSearchAssets = process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER !== 'vercel';

export function syncWikiPublicCatalogArtifacts(): void {
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Catalog public artifacts are missing. Run pnpm build:data first.');
  }
  const searchSources = REGISTERED_VERSION_KEYS.map((version) => ({
    version,
    source: path.join(searchAssetSourceRoot, version, 'search'),
  }));
  if (
    materializeSearchAssets
    && searchSources.some(({ source }) => !fs.existsSync(source))
  ) {
    throw new Error('Catalog search artifacts are missing. Run pnpm build:data first.');
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.copyFileSync(sourcePath, targetPath);

  for (const targetRoot of searchAssetTargetRoots) {
    fs.rmSync(targetRoot, { force: true, recursive: true });
    if (!materializeSearchAssets) continue;
    for (const { version, source } of searchSources) {
      fs.cpSync(source, path.join(targetRoot, version), {
        recursive: true,
      });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncWikiPublicCatalogArtifacts();
}
