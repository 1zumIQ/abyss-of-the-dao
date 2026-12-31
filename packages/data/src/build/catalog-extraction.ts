import fs from 'node:fs';
import path from 'node:path';

import type { LoreData } from '@daoyuan/content/lore/domain';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { getSourcePathForVersion } from '@daoyuan/data/catalog-sources';
import { loadExtractionConfig } from '@daoyuan/data/extraction-config';
import {
  catalogInputPath,
  catalogSeriesPath,
  monorepoRoot,
} from '@daoyuan/data/paths';

import {
  appendSourceImageHistory,
  applySourceImageOverrides,
  discoverSourceImages,
  resolveSourceImageCharacterNames,
  resolveSourceImageLoreTitles,
  type SourceImageDomains,
} from '../images/portrait-sources';
import {
  buildCharacterData,
  buildLoreData,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type ExtractedCharacterData,
  type VersionedCharacterOverlayMap,
} from './data-cleaner';

function readJson(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

function label(pathname: string): string {
  return path.relative(monorepoRoot, pathname);
}

/** The committed manual overlays every series is extracted with. */
export function readCharacterOverlays(): VersionedCharacterOverlayMap {
  const pathname = catalogInputPath('character-overrides.json');
  return parseVersionedCharacterOverlayMap(
    fs.existsSync(pathname) ? readJson(pathname) : {},
    label(pathname),
  );
}

export type ExtractedCatalogVersion = Readonly<{
  source: unknown;
  characters: ExtractedCharacterData;
  lore: LoreData;
  /** Source images under the names of the records that own them. */
  sourceImages: SourceImageDomains;
  overlayCount: number;
}>;

/**
 * One series' records and the source images they own. The catalog build and
 * image sync both start here, so the usages sync writes to the image manifest
 * are the ones the build looks up.
 */
export function extractCatalogVersion(
  version: ConcreteVersionKey,
  manualOverlays: VersionedCharacterOverlayMap,
  generatedAt: Date,
): ExtractedCatalogVersion {
  const sourcePath = getSourcePathForVersion(version);
  const imagesPath = catalogSeriesPath(version, 'images.json');
  const source = readJson(sourcePath);
  const config = loadExtractionConfig(version);
  const discovered = discoverSourceImages({
    imageDiscovery: config.imageDiscovery,
    source,
    sourceLabel: label(sourcePath),
    ...(config.imageDiscovery === 'images-json'
      ? { imagesJson: readJson(imagesPath), imagesLabel: label(imagesPath) }
      : {}),
  });
  const overlays = resolveCharacterOverlaysForVersion(manualOverlays, version);
  const characters = buildCharacterData(
    source,
    generatedAt,
    overlays,
    version,
    manualOverlays.textReplacements,
    config,
  );
  const lore = buildLoreData(source, generatedAt, version, config);
  return {
    source,
    characters,
    lore,
    sourceImages: {
      character: resolveSourceImageCharacterNames(
        appendSourceImageHistory(
          applySourceImageOverrides(discovered.character, manualOverlays.sourceImages[version]),
          manualOverlays.historyImages[version],
        ),
        characters.characters,
        `${version} character source images`,
      ),
      sect: resolveSourceImageLoreTitles(
        discovered.sect,
        lore.entries,
        `${version} sect source images`,
      ),
    },
    overlayCount: Object.keys(overlays).length,
  };
}
