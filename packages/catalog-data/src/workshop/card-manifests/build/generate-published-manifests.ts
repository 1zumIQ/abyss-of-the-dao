import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { PublishedVersionKey } from '@daoyuan/catalog/versioning';
import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import {
  createCardManifestExactNameIndex,
  type CardManifestEnvelopeV2,
  type CardManifestExactNameIndex,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import { buildCardManifestPresentationFromSource } from './presentation-builder';
import { buildCardManifestFromSource } from './source-builder';
import {
  createReviewedCardManifestSourcePlan,
} from './reviewed-source-plan';

export const PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS = [
  'v49',
  'v50',
  'v51',
  'v52',
] as const satisfies readonly PublishedVersionKey[];

const OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-manifests', import.meta.url),
);
const PRESENTATION_OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-presentations', import.meta.url),
);

function sourcePath(catalogVersion: PublishedVersionKey): string {
  return catalogDataPath(`data/catalog/versions/${catalogVersion}/source.json`);
}

function manifestOutputPath(catalogVersion: PublishedVersionKey): string {
  return path.join(OUTPUT_DIRECTORY, `${catalogVersion}.ts`);
}

function presentationOutputPath(catalogVersion: PublishedVersionKey): string {
  return path.join(PRESENTATION_OUTPUT_DIRECTORY, `${catalogVersion}.ts`);
}

function readSource(catalogVersion: PublishedVersionKey): unknown {
  return JSON.parse(fs.readFileSync(sourcePath(catalogVersion), 'utf8')) as unknown;
}

export function buildReviewedCardManifestEnvelope(
  catalogVersion: PublishedVersionKey,
): CardManifestEnvelopeV2 {
  const source = readSource(catalogVersion);
  const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
  return buildCardManifestFromSource(source, plan);
}

export function buildReviewedCardManifestExactNameIndex(): CardManifestExactNameIndex {
  return createCardManifestExactNameIndex(
    PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS.map(
      (catalogVersion) => buildReviewedCardManifestEnvelope(catalogVersion).data,
    ),
  );
}

export function renderPublishedCardManifestModule(
  catalogVersion: PublishedVersionKey,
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

export function renderPublishedCardManifestPresentationModule(
  catalogVersion: PublishedVersionKey,
): string {
  const source = readSource(catalogVersion);
  const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
  const manifest = buildCardManifestFromSource(source, plan);
  const presentation = buildCardManifestPresentationFromSource(source, manifest);
  return [
    '/* This file is generated from an immutable CardManifest and source.json. */',
    '/* Run the catalog-data CardManifest generator; do not edit this projection. */',
    `const presentation: unknown = ${JSON.stringify(presentation, null, 2)};`,
    '',
    'export default presentation;',
    '',
  ].join('\n');
}

export function writePublishedCardManifestModules(): void {
  buildReviewedCardManifestExactNameIndex();
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  fs.mkdirSync(PRESENTATION_OUTPUT_DIRECTORY, { recursive: true });
  for (const catalogVersion of PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS) {
    fs.writeFileSync(
      manifestOutputPath(catalogVersion),
      renderPublishedCardManifestModule(catalogVersion),
      'utf8',
    );
    fs.writeFileSync(
      presentationOutputPath(catalogVersion),
      renderPublishedCardManifestPresentationModule(catalogVersion),
      'utf8',
    );
  }
}

export function assertPublishedCardManifestModulesCurrent(): void {
  buildReviewedCardManifestExactNameIndex();
  const staleArtifacts = PUBLISHED_CARD_MANIFEST_CATALOG_VERSIONS.flatMap(
    (catalogVersion) => {
      const expectedArtifacts = [
        [
          `manifest:${catalogVersion}`,
          manifestOutputPath(catalogVersion),
          renderPublishedCardManifestModule(catalogVersion),
        ],
        [
          `presentation:${catalogVersion}`,
          presentationOutputPath(catalogVersion),
          renderPublishedCardManifestPresentationModule(catalogVersion),
        ],
      ] as const;
      return expectedArtifacts
        .filter(([, targetPath, expected]) => (
          !fs.existsSync(targetPath)
          || fs.readFileSync(targetPath, 'utf8') !== expected
        ))
        .map(([label]) => label);
    },
  );
  if (staleArtifacts.length > 0) {
    throw new Error(
      `Published CardManifest modules are stale: ${staleArtifacts.join(', ')}`,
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
