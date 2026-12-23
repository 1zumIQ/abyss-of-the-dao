import path from 'node:path';
import { cardSourceFile } from '@daoyuan/content/versioning/cards';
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
export function catalogDataCardSourcePath(coreVersion: string, root = catalogDataPackageRoot): string {
  return path.join(root, cardSourceFile(coreVersion));
}

/** An input every series shares: overrides, extraction settings, the image manifest and the pinyin dictionary. */
export function catalogInputPath(
  file: 'character-overrides.json' | 'extraction-settings.json' | 'image-assets.json' | 'search-pinyin-dictionary.json',
  root = catalogDataPackageRoot,
): string {
  return path.join(root, 'data', 'catalog', file);
}

/** One of a series' own committed inputs. */
export function catalogSeriesPath(
  series: string,
  file: 'images.json' | 'term-summaries.json' | 'cover.png',
  root = catalogDataPackageRoot,
): string {
  return path.join(root, 'data', 'catalog', 'versions', series, file);
}

/** A path in the generated catalog; staging builds and tests pass their own output root. */
export function generatedCatalogPath(root: string, ...segments: string[]): string {
  return path.join(root, 'generated', 'catalog', ...segments);
}
