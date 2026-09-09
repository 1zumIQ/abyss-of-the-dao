import path from 'node:path';
import { cardSourceFile } from '@daoyuan/catalog/versioning/cards';
import { fileURLToPath } from 'node:url';

export const catalogDataPackageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

export const monorepoRoot = path.resolve(catalogDataPackageRoot, '../..');

export function catalogDataPath(...segments: string[]): string {
  return path.join(catalogDataPackageRoot, ...segments);
}

/** Absolute path to the fixed source bytes for one exact game/card version. */
export function catalogDataCardSourcePath(coreVersion: string): string {
  return catalogDataPath(cardSourceFile(coreVersion));
}
