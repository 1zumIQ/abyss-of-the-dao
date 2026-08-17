import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  createCardManifestExactNameIndex,
  WORKSHOP_CHARACTER_POOL_SLOTS,
  type CardManifestCatalogVersion,
  type CardManifestEnvelopeV2,
  type CardManifestExactNameIndex,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import { buildCardManifestPresentationFromSource } from './presentation-builder';
import {
  buildCardManifestFromSource,
  buildWorkshopCharacterPoolArtifacts,
} from './source-builder';
import {
  createReviewedCardManifestSourcePlan,
} from './reviewed-source-plan';

const OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-manifests', import.meta.url),
);
const PRESENTATION_OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-presentations', import.meta.url),
);
const CHARACTER_POOLS_OUTPUT_PATH = fileURLToPath(
  new URL('../character-pools.ts', import.meta.url),
);

function sourcePath(catalogVersion: CardManifestCatalogVersion): string {
  return catalogDataPath(`data/catalog/versions/${catalogVersion}/source.json`);
}

function manifestOutputPath(catalogVersion: CardManifestCatalogVersion): string {
  return path.join(OUTPUT_DIRECTORY, `${catalogVersion}.ts`);
}

function presentationOutputPath(catalogVersion: CardManifestCatalogVersion): string {
  return path.join(PRESENTATION_OUTPUT_DIRECTORY, `${catalogVersion}.ts`);
}

function readSource(catalogVersion: CardManifestCatalogVersion): unknown {
  return JSON.parse(fs.readFileSync(sourcePath(catalogVersion), 'utf8')) as unknown;
}

export function buildReviewedCardManifestEnvelope(
  catalogVersion: CardManifestCatalogVersion,
): CardManifestEnvelopeV2 {
  const source = readSource(catalogVersion);
  const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
  return buildCardManifestFromSource(source, plan);
}

export function buildReviewedCardManifestExactNameIndex(): CardManifestExactNameIndex {
  return createCardManifestExactNameIndex(
    CARD_MANIFEST_CATALOG_VERSIONS.map(
      (catalogVersion) => buildReviewedCardManifestEnvelope(catalogVersion).data,
    ),
  );
}

export function renderPublishedCardManifestModule(
  catalogVersion: CardManifestCatalogVersion,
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
  catalogVersion: CardManifestCatalogVersion,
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

export function renderPublishedWorkshopCharacterPoolsModule(): string {
  const pools = Object.fromEntries(
    (['v52', 'v53'] as const).map((catalogVersion) => {
      const source = readSource(catalogVersion);
      const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
      const sourceRegexEntries = plan.entries.filter((entry): entry is Extract<
        typeof entry,
        { kind: 'regex'; provenance: 'source-backed' }
      > => entry.kind === 'regex' && entry.provenance === 'source-backed');
      return [
        plan.coreVersion,
        buildWorkshopCharacterPoolArtifacts(
          source,
          plan.coreVersion,
          sourceRegexEntries,
        ).legacyPools,
      ] as const;
    }),
  );
  return [
    '/* This file is generated from reviewed character-pool Regex sources. */',
    '/* Run the catalog-data CardManifest generator; do not edit this projection. */',
    "export { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';",
    '',
    `export const WORKSHOP_CHARACTER_POOL_SLOTS = Object.freeze(${JSON.stringify(WORKSHOP_CHARACTER_POOL_SLOTS, null, 2)} as const);`,
    '',
    'export type WorkshopCharacterPoolSlot = typeof WORKSHOP_CHARACTER_POOL_SLOTS[number];',
    'export type WorkshopCharacterPoolCoreVersion = keyof typeof RAW_POOLS;',
    'export type WorkshopLegacyCharacterPools = readonly [',
    '  readonly string[], readonly string[], readonly string[], readonly string[],',
    '  readonly string[], readonly string[], readonly string[], readonly string[],',
    '];',
    '',
    `const RAW_POOLS = ${JSON.stringify(pools, null, 2)} as const;`,
    '',
    'function freezePools(pools: WorkshopLegacyCharacterPools): WorkshopLegacyCharacterPools {',
    '  return Object.freeze(pools.map((pool) => Object.freeze([...pool]))) as unknown as WorkshopLegacyCharacterPools;',
    '}',
    '',
    'export const WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION = Object.freeze({',
    "  '5.2.0': freezePools(RAW_POOLS['5.2.0']),",
    "  '5.3.0': freezePools(RAW_POOLS['5.3.0']),",
    '});',
    '',
    'export function getWorkshopLegacyCharacterPools(',
    '  coreVersion: string,',
    '): WorkshopLegacyCharacterPools | null {',
    '  if (!Object.hasOwn(WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION, coreVersion)) {',
    '    return null;',
    '  }',
    '  return WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION[',
    '    coreVersion as WorkshopCharacterPoolCoreVersion',
    '  ];',
    '}',
    '',
  ].join('\n');
}

export function writePublishedCardManifestModules(): void {
  buildReviewedCardManifestExactNameIndex();
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  fs.mkdirSync(PRESENTATION_OUTPUT_DIRECTORY, { recursive: true });
  fs.writeFileSync(
    CHARACTER_POOLS_OUTPUT_PATH,
    renderPublishedWorkshopCharacterPoolsModule(),
    'utf8',
  );
  for (const catalogVersion of CARD_MANIFEST_CATALOG_VERSIONS) {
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
  const staleArtifacts = [
    ...(fs.existsSync(CHARACTER_POOLS_OUTPUT_PATH)
      && fs.readFileSync(CHARACTER_POOLS_OUTPUT_PATH, 'utf8')
        === renderPublishedWorkshopCharacterPoolsModule()
      ? []
      : ['character-pools']),
    ...CARD_MANIFEST_CATALOG_VERSIONS.flatMap((catalogVersion) => {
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
    }),
  ];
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
