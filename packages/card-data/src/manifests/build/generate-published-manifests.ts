import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import {
  createCardManifestExactNameIndex,
  type CardManifestExactNameIndex,
} from '@daoyuan/rules/card-manifest-integrity';
import {
  WORKSHOP_CHARACTER_POOL_SLOTS,
  type CardManifestEnvelopeV1,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';

import {
  buildCardManifestFromParsedSource,
  cardSourceJsonSchema,
} from './source-builder';
import {
  planReviewedCardSource,
} from './reviewed-source-plan';

const OUTPUT_DIRECTORY = fileURLToPath(
  new URL('../published-manifests', import.meta.url),
);
const DELTA_HELPER_OUTPUT_PATH = path.join(OUTPUT_DIRECTORY, '_delta.ts');
const CHARACTER_POOLS_OUTPUT_PATH = fileURLToPath(
  new URL('../character-pools.ts', import.meta.url),
);
const LOADERS_OUTPUT_PATH = fileURLToPath(new URL('../published-loaders.ts', import.meta.url));
const MAX_DELTA_CHAIN_LENGTH = 10;

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepEqualJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left)) {
    return Array.isArray(right)
      && left.length === right.length
      && left.every((item, index) => deepEqualJson(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key) => Object.hasOwn(right, key) && deepEqualJson(left[key], right[key]));
  }
  return false;
}

function computeObjectPatch(base: unknown, target: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(target)) return target;
  if (Object.hasOwn(target, '$del')) {
    throw new Error('CardManifest delta patch cannot encode reserved $del key');
  }
  const patch: PlainObject = {};
  const removed = Object.keys(base).filter((key) => !Object.hasOwn(target, key));
  if (removed.length > 0) patch.$del = removed;
  for (const [key, value] of Object.entries(target)) {
    if (!Object.hasOwn(base, key)) {
      patch[key] = value;
    } else if (!deepEqualJson(base[key], value)) {
      patch[key] = computeObjectPatch(base[key], value);
    }
  }
  return patch;
}

function computeManifestDelta(
  base: CardManifestEnvelopeV1,
  target: CardManifestEnvelopeV1,
): PlainObject {
  const baseData = base.data as unknown as PlainObject;
  const targetData = target.data as unknown as PlainObject;
  const delta: PlainObject = {};
  const deletedTopLevel: string[] = [];

  for (const key of ['coreVersion', 'contentVersion', 'source'] as const) {
    const inBase = Object.hasOwn(baseData, key) && baseData[key] !== undefined;
    const inTarget = Object.hasOwn(targetData, key) && targetData[key] !== undefined;
    if (!inTarget && inBase) {
      deletedTopLevel.push(key);
    } else if (inTarget && (!inBase || !deepEqualJson(baseData[key], targetData[key]))) {
      delta[key] = inBase ? computeObjectPatch(baseData[key], targetData[key]) : targetData[key];
    }
  }
  if (deletedTopLevel.length > 0) delta.$del = deletedTopLevel;

  const baseComponents = baseData.components as readonly PlainObject[];
  const targetComponents = targetData.components as readonly PlainObject[];
  const baseComponentsById = new Map(baseComponents.map((item) => [String(item.id), item]));
  const baseComponentOrder = baseComponents.map((item) => String(item.id));
  const targetComponentOrder = targetComponents.map((item) => String(item.id));
  if (!deepEqualJson(baseComponentOrder, targetComponentOrder)) {
    delta.componentOrder = targetComponentOrder;
  }
  const componentPatches: PlainObject = {};
  for (const item of targetComponents) {
    const id = String(item.id);
    const previous = baseComponentsById.get(id);
    if (previous === undefined) {
      componentPatches[id] = item;
    } else if (!deepEqualJson(previous, item)) {
      componentPatches[id] = computeObjectPatch(previous, item);
    }
  }
  if (Object.keys(componentPatches).length > 0) delta.components = componentPatches;

  const baseEntries = baseData.entries as readonly PlainObject[];
  const targetEntries = targetData.entries as readonly PlainObject[];
  const baseEntriesById = new Map(baseEntries.map((item) => [String(item.entryId), item]));
  const baseEntryOrder = baseEntries.map((item) => String(item.entryId));
  const targetEntryOrder = targetEntries.map((item) => String(item.entryId));
  if (!deepEqualJson(baseEntryOrder, targetEntryOrder)) {
    delta.entryOrder = targetEntryOrder;
  }
  const entryPatches: PlainObject = {};
  for (const item of targetEntries) {
    const id = String(item.entryId);
    const previous = baseEntriesById.get(id);
    if (previous === undefined) {
      entryPatches[id] = item;
    } else if (!deepEqualJson(previous, item)) {
      entryPatches[id] = computeObjectPatch(previous, item);
    }
  }
  if (Object.keys(entryPatches).length > 0) delta.entries = entryPatches;

  return delta;
}

function renderPublishedCardManifestDeltaHelper(): string {
  return [
    '/* Generated by the CardManifest generator; do not edit. */',
    'type PlainObject = Record<string, unknown>;',
    '',
    'function isPlainObject(value: unknown): value is PlainObject {',
    '  return typeof value === \'object\' && value !== null && !Array.isArray(value);',
    '}',
    '',
    'function applyObjectPatch(base: unknown, patch: unknown): unknown {',
    '  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;',
    '  const result: PlainObject = { ...base };',
    '  if (Array.isArray(patch.$del)) {',
    '    for (const key of patch.$del) {',
    '      if (typeof key === \'string\') delete result[key];',
    '    }',
    '  }',
    '  for (const [key, value] of Object.entries(patch)) {',
    '    if (key === \'$del\') continue;',
    '    result[key] = Object.hasOwn(result, key) ? applyObjectPatch(result[key], value) : value;',
    '  }',
    '  return result;',
    '}',
    '',
    'function applyKeyedList(',
    '  baseItems: readonly PlainObject[],',
    '  idKey: string,',
    '  order: readonly string[] | undefined,',
    '  patches: PlainObject | undefined,',
    '): PlainObject[] {',
    '  const byId = new Map<string, PlainObject>();',
    '  const baseOrder: string[] = [];',
    '  for (const item of baseItems) {',
    '    const id = String(item[idKey]);',
    '    byId.set(id, item);',
    '    baseOrder.push(id);',
    '  }',
    '  return (order ?? baseOrder).map((id) => {',
    '    const existing = byId.get(id);',
    '    if (patches === undefined || !Object.hasOwn(patches, id)) return existing!;',
    '    const patch = patches[id];',
    '    return existing === undefined ? (patch as PlainObject) : (applyObjectPatch(existing, patch) as PlainObject);',
    '  });',
    '}',
    '',
    'export interface CardManifestDelta {',
    '  readonly $del?: readonly string[];',
    '  readonly coreVersion?: string;',
    '  readonly contentVersion?: number;',
    '  readonly source?: unknown;',
    '  readonly componentOrder?: readonly string[];',
    '  readonly components?: PlainObject;',
    '  readonly entryOrder?: readonly string[];',
    '  readonly entries?: PlainObject;',
    '}',
    '',
    'export function applyManifestDelta(base: unknown, delta: CardManifestDelta): unknown {',
    '  const envelope = base as Readonly<{ schemaVersion: number; data: PlainObject }>;',
    '  const baseData = envelope.data;',
    '  const nextData: PlainObject = { ...baseData };',
    '  for (const key of delta.$del ?? []) delete nextData[key];',
    '  if (delta.coreVersion !== undefined) nextData.coreVersion = delta.coreVersion;',
    '  if (delta.contentVersion !== undefined) nextData.contentVersion = delta.contentVersion;',
    '  if (delta.source !== undefined) nextData.source = applyObjectPatch(baseData.source, delta.source);',
    '  if (delta.componentOrder !== undefined || delta.components !== undefined) {',
    '    nextData.components = applyKeyedList(',
    '      baseData.components as readonly PlainObject[],',
    '      \'id\',',
    '      delta.componentOrder,',
    '      delta.components,',
    '    );',
    '  }',
    '  if (delta.entryOrder !== undefined || delta.entries !== undefined) {',
    '    nextData.entries = applyKeyedList(',
    '      baseData.entries as readonly PlainObject[],',
    '      \'entryId\',',
    '      delta.entryOrder,',
    '      delta.entries,',
    '    );',
    '  }',
    '  return { schemaVersion: envelope.schemaVersion, data: nextData };',
    '}',
    '',
  ].join('\n');
}

function renderPublishedCardManifestLoaders(): string {
  return [
    '/* Generated by the CardManifest generator; do not edit. */',
    "import type { CardManifestCoreVersion } from '@daoyuan/content/versioning/cards';",
    "import type { PublishedCardManifestSource } from './loader';",
    '',
    'export const publishedCardManifestSources = {',
    ...CARD_MANIFEST_CORE_VERSIONS.map((coreVersion) => (
      `  '${coreVersion}': async () => (await import('./published-manifests/${coreVersion}')).default,`
    )),
    '} satisfies Record<CardManifestCoreVersion, PublishedCardManifestSource>;',
    '',
  ].join('\n');
}

function manifestOutputPath(coreVersion: CardManifestCoreVersion): string {
  return path.join(OUTPUT_DIRECTORY, `${coreVersion}.ts`);
}

function readSource(coreVersion: CardManifestCoreVersion): unknown {
  return JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as unknown;
}

export function buildReviewedCardManifestEnvelope(
  coreVersion: CardManifestCoreVersion,
): CardManifestEnvelopeV1 {
  return buildReviewedCardArtifacts(coreVersion).envelope;
}

function buildReviewedCardArtifacts(coreVersion: CardManifestCoreVersion) {
  const source = cardSourceJsonSchema.parse(readSource(coreVersion));
  const { plan, characterPoolArtifacts } = planReviewedCardSource(source, coreVersion);
  return { coreVersion, envelope: buildCardManifestFromParsedSource(source, plan), pools: characterPoolArtifacts?.legacyPools };
}

export function buildReviewedCardManifestExactNameIndex(): CardManifestExactNameIndex {
  return createCardManifestExactNameIndex(
    CARD_MANIFEST_CORE_VERSIONS.map(
      (coreVersion) => buildReviewedCardManifestEnvelope(coreVersion).data,
    ),
  );
}

function renderPublishedCardManifestModule(
  envelope: CardManifestEnvelopeV1,
): string {
  return [
    '/* This file is generated from reviewed built-in identity facts and source.json. */',
    '/* Run the card-data CardManifest generator; do not edit this projection. */',
    `const manifest: unknown = ${JSON.stringify(envelope, null, 2)};`,
    '',
    'export default manifest;',
    '',
  ].join('\n');
}

function renderPublishedCardManifestDeltaModule(
  baseCoreVersion: CardManifestCoreVersion,
  delta: PlainObject,
): string {
  return [
    '/* This file is generated from reviewed built-in identity facts and source.json. */',
    '/* Run the card-data CardManifest generator; do not edit this projection. */',
    `import base from './${baseCoreVersion}';`,
    "import { applyManifestDelta } from './_delta';",
    '',
    `const manifest: unknown = applyManifestDelta(base, ${JSON.stringify(delta, null, 2)});`,
    '',
    'export default manifest;',
    '',
  ].join('\n');
}

function renderPublishedWorkshopCharacterPoolsModule(poolsByVersion: ReadonlyMap<CardManifestCoreVersion, WorkshopLegacyCharacterPools | undefined>): string {
  const uniqueSlots = new Map<string, string>();
  const uniqueTuples = new Map<string, string>();
  const versionPools = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions.map((coreVersion) => {
    const legacyPools = poolsByVersion.get(coreVersion);
    if (!legacyPools) throw new Error(`Missing character pools for ${coreVersion}`);
    const slotNames = legacyPools.map((slot) => {
      const serializedSlot = JSON.stringify(slot, null, 2);
      let slotName = uniqueSlots.get(serializedSlot);
      if (slotName === undefined) {
        slotName = `slot${uniqueSlots.size}`;
        uniqueSlots.set(serializedSlot, slotName);
      }
      return slotName;
    });
    const tupleExpression = `[${slotNames.join(', ')}]`;
    let tupleName = uniqueTuples.get(tupleExpression);
    if (tupleName === undefined) {
      tupleName = `pools${uniqueTuples.size}`;
      uniqueTuples.set(tupleExpression, tupleName);
    }
    return `  '${coreVersion}': ${tupleName},`;
  });
  return [
    '/* This file is generated from reviewed character-pool Regex sources. */',
    '/* Run the card-data CardManifest generator; do not edit this projection. */',
    '',
    `export const WORKSHOP_CHARACTER_POOL_SLOTS = Object.freeze(${JSON.stringify(WORKSHOP_CHARACTER_POOL_SLOTS, null, 2)} as const);`,
    '',
    'export type WorkshopCharacterPoolSlot = typeof WORKSHOP_CHARACTER_POOL_SLOTS[number];',
    'export type WorkshopCharacterPoolCoreVersion = keyof typeof WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION;',
    'export type WorkshopLegacyCharacterPools = readonly [',
    '  readonly string[], readonly string[], readonly string[], readonly string[],',
    '  readonly string[], readonly string[], readonly string[], readonly string[],',
    '];',
    '',
    'function freezeSlot(slot: readonly string[]): readonly string[] {',
    '  return Object.freeze(slot);',
    '}',
    '',
    'function freezePools(pools: WorkshopLegacyCharacterPools): WorkshopLegacyCharacterPools {',
    '  return Object.freeze(pools);',
    '}',
    '',
    ...Array.from(uniqueSlots, ([slot, name]) => `const ${name} = freezeSlot(${slot});`),
    '',
    ...Array.from(uniqueTuples, ([tuple, name]) => `const ${name} = freezePools(${tuple});`),
    '',
    'export const WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION = Object.freeze({',
    ...versionPools,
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

export type PublishedCardManifestArtifact = Readonly<{
  path: string;
  label: string;
  coreVersion?: CardManifestCoreVersion;
  contents: string;
}>;

/** Every CardManifest projection with the bytes generation would write. */
export function renderPublishedCardManifestArtifacts(): readonly PublishedCardManifestArtifact[] {
  const cards = CARD_MANIFEST_CORE_VERSIONS.map(buildReviewedCardArtifacts);
  createCardManifestExactNameIndex(cards.map(({ envelope }) => envelope.data));
  const pools = new Map(cards.map(({ coreVersion, pools }) => [coreVersion, pools]));
  const manifestArtifacts: PublishedCardManifestArtifact[] = [];
  let previousCard: (typeof cards)[number] | undefined;
  let chainLength = 0;
  let cumulativeDeltaChars = 0;

  for (const card of cards) {
    const fullContents = renderPublishedCardManifestModule(card.envelope);
    let contents = fullContents;
    if (previousCard !== undefined && chainLength < MAX_DELTA_CHAIN_LENGTH) {
      const delta = computeManifestDelta(previousCard.envelope, card.envelope);
      const deltaContents = renderPublishedCardManifestDeltaModule(previousCard.coreVersion, delta);
      const nextCumulativeDeltaChars = cumulativeDeltaChars + deltaContents.length;
      if (
        deltaContents.length * 2 < fullContents.length
        && nextCumulativeDeltaChars * 10 <= fullContents.length * 3
      ) {
        contents = deltaContents;
        chainLength += 1;
        cumulativeDeltaChars = nextCumulativeDeltaChars;
      } else {
        chainLength = 0;
        cumulativeDeltaChars = 0;
      }
    } else {
      chainLength = 0;
      cumulativeDeltaChars = 0;
    }
    manifestArtifacts.push({
      path: manifestOutputPath(card.coreVersion),
      label: `manifest:${card.coreVersion}`,
      coreVersion: card.coreVersion,
      contents,
    });
    previousCard = card;
  }

  return [
    { path: LOADERS_OUTPUT_PATH, label: 'published-loaders', contents: renderPublishedCardManifestLoaders() },
    { path: CHARACTER_POOLS_OUTPUT_PATH, label: 'character-pools', contents: renderPublishedWorkshopCharacterPoolsModule(pools) },
    { path: DELTA_HELPER_OUTPUT_PATH, label: 'manifest-delta-helper', contents: renderPublishedCardManifestDeltaHelper() },
    ...manifestArtifacts,
  ];
}

export function writePublishedCardManifestModules(): void {
  const artifacts = renderPublishedCardManifestArtifacts();
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  for (const artifact of artifacts) fs.writeFileSync(artifact.path, artifact.contents, 'utf8');
}

export function assertPublishedCardManifestModulesCurrent(): void {
  const staleArtifacts = renderPublishedCardManifestArtifacts()
    .filter(({ path: target, contents }) => !fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== contents)
    .map(({ label }) => label);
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
