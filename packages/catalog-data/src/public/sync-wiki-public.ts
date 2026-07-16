import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';

const sourcePath = path.join(catalogDataPackageRoot, 'generated/public/applause-character-registry.json');
const targetPath = path.join(monorepoRoot, 'apps/wiki/public/applause-character-registry.json');

export function syncWikiPublicCatalogArtifacts(): void {
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Catalog public artifacts are missing. Run pnpm build:data first.');
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.copyFileSync(sourcePath, targetPath);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncWikiPublicCatalogArtifacts();
}
