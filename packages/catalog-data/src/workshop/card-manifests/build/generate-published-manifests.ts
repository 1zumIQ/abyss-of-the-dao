import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import type { CardManifestEnvelopeV1 } from '@daoyuan/catalog-data/workshop-card-manifests';

import { buildCardManifestFromSource } from './source-builder';
import {
  createReviewedCardManifestSourcePlan,
} from './reviewed-source-plan';
import type { CatalogVersionKey } from './builtin-entry-registry';

export const PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS = [
  'v49',
  'v50',
  'v51',
  'v52',
] as const satisfies readonly CatalogVersionKey[];

const OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-manifests', import.meta.url),
);

function sourcePath(catalogVersion: CatalogVersionKey): string {
  return catalogDataPath(`data/catalog/versions/${catalogVersion}/source.json`);
}

function outputPath(catalogVersion: CatalogVersionKey): string {
  return path.join(OUTPUT_DIRECTORY, `${catalogVersion}.ts`);
}

function readSource(catalogVersion: CatalogVersionKey): unknown {
  return JSON.parse(fs.readFileSync(sourcePath(catalogVersion), 'utf8')) as unknown;
}

export function buildReviewedCardManifestEnvelope(
  catalogVersion: CatalogVersionKey,
): CardManifestEnvelopeV1 {
  const source = readSource(catalogVersion);
  const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
  return buildCardManifestFromSource(source, plan);
}

export function renderPublishedCardManifestModule(
  catalogVersion: CatalogVersionKey,
): string {
  const envelope = buildReviewedCardManifestEnvelope(catalogVersion);
  return [
    '/* This file is generated from reviewed built-in identity facts and source.json. */',
    '/* Run the catalog-data CardManifest generator; do not edit this projection. */',
    `const manifest: unknown = ${JSON.stringify(envelope, null, 2)};`,
    '',
    'export default manifest;',
    '',
  ].join('\n');
}

export function writePublishedCardManifestModules(): void {
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  for (const catalogVersion of PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS) {
    fs.writeFileSync(
      outputPath(catalogVersion),
      renderPublishedCardManifestModule(catalogVersion),
      'utf8',
    );
  }
}

export function assertPublishedCardManifestModulesCurrent(): void {
  const staleVersions = PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS.filter((catalogVersion) => {
    const targetPath = outputPath(catalogVersion);
    return !fs.existsSync(targetPath)
      || fs.readFileSync(targetPath, 'utf8') !== renderPublishedCardManifestModule(catalogVersion);
  });
  if (staleVersions.length > 0) {
    throw new Error(
      `Published CardManifest modules are stale: ${staleVersions.join(', ')}`,
    );
  }
}

function runCli(): void {
  if (process.argv.includes('--check')) {
    assertPublishedCardManifestModulesCurrent();
    return;
  }
  writePublishedCardManifestModules();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
