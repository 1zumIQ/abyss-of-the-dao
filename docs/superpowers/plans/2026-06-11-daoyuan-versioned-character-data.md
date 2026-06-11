# Daoyuan Versioned Character Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single version selector backed by `latest`, `v49`, `v50`, and `v51` data files, with build-time versioned character data and share links that resolve against the stored version.

**Architecture:** Add `shared/version.ts` as the single version model for frontend, API, OG, and build scripts. Convert data generation into a version matrix that emits `public/data/v49.json`, `public/data/v50.json`, `public/data/v51.json`, and `public/data.json` for `latest`. Then update frontend loading and server handlers so `version` always selects the matching data file, while new short links persist concrete versions.

**Tech Stack:** TypeScript, Vite, React 19, Vitest, Vercel Web Handlers, Node `fs/path`, static JSON imports.

---

## Scope Check

The spec spans data generation, frontend loading, share API, and OG rendering. These are dependent surfaces of one version model, so they should be implemented in one plan with separate commits and verification checkpoints.

## File Structure

- Create `shared/version.ts`: shared version keys, labels, default/latest constants, parsing helpers, and data path helper.
- Create `shared/version.test.ts`: isolated version helper tests.
- Modify `shared/character.ts`: use `VersionKey`/`ConcreteVersionKey`, move source version typing to the shared version model, and make `characterImageFor` read only the selected concrete version.
- Modify `shared/character.test.ts`: update image helper tests and remove `normalizeImageVersion` coverage.
- Modify `api/character.ts`: re-export version helpers/types used by server tests and compatibility callers.
- Modify `scripts/data-cleaner.ts`: accept image maps by concrete version, compute missing images against the selected version, and parse versioned overlays.
- Modify `scripts/data-cleaner.test.ts`: cover versioned image selection and versioned override merge behavior.
- Modify `scripts/build-data.ts`: generate all concrete data files plus the `latest` compatibility file.
- Modify `scripts/build-data.test.ts` and `scripts/build-data.integration.test.ts`: cover source mapping, output paths, and real data generation.
- Modify `src/data/loadCharacterData.ts`: load `dataPathForVersion(version)` and validate `VersionKey`.
- Modify `src/data/loadCharacterData.test.ts`: cover `latest`, concrete version paths, base URL behavior, and bad data.
- Modify `src/domain/share.ts`: normalize landing payload `version` through `shared/version.ts`.
- Modify `src/App.tsx`: store a `VersionKey`, load data per version, resolve share payload before loading short-link data, and clear modal state on manual version switches.
- Modify `src/App.test.tsx`: cover `latest`, concrete loading, short-link version priority, localStorage, and manual switching.
- Modify `src/components/FilterPanel.tsx`: rename the selector API to version terminology and include `latest`.
- Modify `src/components/CharacterCard.tsx`, `src/components/CharacterModal.tsx`, `src/components/ShareButton.tsx`: pass `VersionKey` through image lookup and share creation.
- Modify `src/components/ShareButton.test.tsx`: assert `version` uses the page version key.
- Modify `api/share-store.ts`: validate stored `version` through `normalizeVersionKey`.
- Modify `api/share.ts`: load the data set by request or payload version and persist concrete versions for new short links.
- Modify `api/og.tsx`: load the data set by direct or stored version and render the matching image.
- Modify `scripts/share-shortlink.test.ts` and `scripts/og-layout.test.ts`: cover versioned server behavior, `latest`, and legacy missing-version payloads.
- Modify `scripts/api-module-format.test.ts`: ensure compiled API imports `shared/version`.
- Generate `public/data/v49.json`, `public/data/v50.json`, `public/data/v51.json`, and refresh `public/data.json`.

## Task 1: Shared Version Model

**Files:**
- Create: `shared/version.ts`
- Create: `shared/version.test.ts`
- Modify: `shared/character.ts`
- Modify: `shared/character.test.ts`
- Modify: `api/character.ts`

- [ ] **Step 1: Write failing shared version tests**

Create `shared/version.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LEGACY_SHARE_VERSION_KEY,
  dataPathForVersion,
  isConcreteVersionKey,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
} from './version';

describe('shared version helpers', () => {
  it('normalizes supported version keys', () => {
    expect(normalizeVersionKey('v49')).toBe('v49');
    expect(normalizeVersionKey(' V50 ')).toBe('v50');
    expect(normalizeVersionKey('LATEST')).toBe('latest');
    expect(normalizeVersionKey('bad')).toBeUndefined();
    expect(normalizeVersionKey(undefined)).toBeUndefined();
  });

  it('defaults ordinary entry points to latest', () => {
    expect(DEFAULT_VERSION_KEY).toBe('latest');
    expect(versionKeyOrDefault(undefined)).toBe('latest');
    expect(versionKeyOrDefault('bad', 'v49')).toBe('v49');
  });

  it('resolves latest and concrete versions', () => {
    expect(LATEST_CONCRETE_VERSION).toBe('v51');
    expect(LEGACY_SHARE_VERSION_KEY).toBe('v51');
    expect(resolveConcreteVersionKey('latest')).toBe('v51');
    expect(resolveConcreteVersionKey('v49')).toBe('v49');
    expect(isConcreteVersionKey('latest')).toBe(false);
    expect(isConcreteVersionKey('v50')).toBe(true);
  });

  it('maps version keys to public data paths', () => {
    expect(dataPathForVersion('latest')).toBe('data.json');
    expect(dataPathForVersion('v49')).toBe('data/v49.json');
    expect(dataPathForVersion('v50')).toBe('data/v50.json');
    expect(dataPathForVersion('v51')).toBe('data/v51.json');
  });
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run: `pnpm exec vitest run shared/version.test.ts`

Expected: FAIL with an import error for `./version`.

- [ ] **Step 3: Implement `shared/version.ts`**

Create `shared/version.ts`:

```ts
export const CONCRETE_VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export type ConcreteVersionKey = (typeof CONCRETE_VERSION_KEYS)[number];

export const LATEST_VERSION_KEY = 'latest' as const;
export type LatestVersionKey = typeof LATEST_VERSION_KEY;
export type VersionKey = ConcreteVersionKey | LatestVersionKey;

export const VERSION_KEYS = ['v49', 'v50', 'v51', LATEST_VERSION_KEY] as const satisfies readonly VersionKey[];
export const LATEST_CONCRETE_VERSION: ConcreteVersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_VERSION_KEY;
export const LEGACY_SHARE_VERSION_KEY: ConcreteVersionKey = 'v51';

export const VERSION_LABELS = {
  latest: '最新',
  v51: '5.1',
  v50: '5.0',
  v49: '4.9',
} as const satisfies Record<VersionKey, string>;

export function normalizeVersionKey(value: unknown): VersionKey | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return VERSION_KEYS.includes(normalized as VersionKey) ? (normalized as VersionKey) : undefined;
}

export function versionKeyOrDefault(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function isConcreteVersionKey(value: VersionKey): value is ConcreteVersionKey {
  return CONCRETE_VERSION_KEYS.includes(value as ConcreteVersionKey);
}

export function resolveConcreteVersionKey(version: VersionKey): ConcreteVersionKey {
  return version === LATEST_VERSION_KEY ? LATEST_CONCRETE_VERSION : version;
}

export function dataPathForVersion(version: VersionKey): 'data.json' | `data/${ConcreteVersionKey}.json` {
  return version === LATEST_VERSION_KEY ? 'data.json' : `data/${version}.json`;
}
```

- [ ] **Step 4: Update character version types and image lookup**

In `shared/character.ts`, replace the image-version declarations and `sourceVersion` type with shared version imports:

```ts
import {
  CONCRETE_VERSION_KEYS,
  resolveConcreteVersionKey,
  type ConcreteVersionKey,
  type VersionKey,
} from './version';

export type { ConcreteVersionKey, VersionKey } from './version';
```

Use these declarations:

```ts
export interface CharacterImages {
  v49: string;
  v50: string;
  v51: string;
}

export interface CharacterData {
  schemaVersion: 1;
  sourceVersion: VersionKey;
  generatedAt: string;
  stats: {
    sourceEntries: number;
    characterCount: number;
    imageCount49: number;
    imageCount50: number;
    imageCount51: number;
    excludedEntries: number;
    namelessCount: number;
    missingGenderCount: number;
    missingRealmCount: number;
    missingImageCount: number;
  };
  characters: CharacterRecord[];
}

export function characterImageFor(character: Pick<CharacterRecord, 'images'>, version: VersionKey): string {
  const concreteVersion = resolveConcreteVersionKey(version);
  return character.images[concreteVersion] ?? '';
}

export { CONCRETE_VERSION_KEYS };
export type CharacterVersion = VersionKey;
export type CharacterConcreteVersion = ConcreteVersionKey;
```

Remove `IMAGE_VERSIONS`, `ImageVersion`, `SourceVersion`, `DEFAULT_IMAGE_VERSION`, `SUPPORTED_SOURCE_VERSIONS`, and `normalizeImageVersion` from `shared/character.ts`.

- [ ] **Step 5: Update character helper tests**

Replace `shared/character.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { characterImageFor } from './character';

describe('shared character helpers', () => {
  it('reads the selected concrete version image only', () => {
    expect(characterImageFor({ images: { v49: '', v50: 'v50.png', v51: '' } }, 'v51')).toBe('');
    expect(characterImageFor({ images: { v49: '', v50: 'v50.png', v51: '' } }, 'v50')).toBe('v50.png');
  });

  it('resolves latest to the current latest concrete version', () => {
    expect(characterImageFor({ images: { v49: '', v50: '', v51: 'fresh.png' } }, 'latest')).toBe('fresh.png');
  });
});
```

- [ ] **Step 6: Update API compatibility re-export**

Replace `api/character.ts` with:

```ts
export { characterImageFor } from '../shared/character';
export type { CharacterConcreteVersion, CharacterVersion } from '../shared/character';
export {
  CONCRETE_VERSION_KEYS,
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LATEST_VERSION_KEY,
  VERSION_KEYS,
  VERSION_LABELS,
  dataPathForVersion,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
} from '../shared/version';
export type { ConcreteVersionKey, VersionKey } from '../shared/version';
```

- [ ] **Step 7: Run shared tests**

Run: `pnpm exec vitest run shared/version.test.ts shared/character.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add shared/version.ts shared/version.test.ts shared/character.ts shared/character.test.ts api/character.ts
git commit -m "feat(version): add shared version model"
```

## Task 2: Versioned Data Cleaner and Overrides

**Files:**
- Modify: `scripts/data-cleaner.ts`
- Modify: `scripts/data-cleaner.test.ts`

- [ ] **Step 1: Add failing tests for versioned images and overlays**

In `scripts/data-cleaner.test.ts`, update imports:

```ts
import {
  buildCharacterData,
  mergeCharacterOverlayMaps,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from './data-cleaner';
```

Add these tests near the existing `buildCharacterData` and overlay tests:

```ts
it('stores only the selected concrete version image in generated version data', () => {
  const source = {
    data: {
      character_book: {
        entries: [
          {
            id: 2,
            comment: '详细人物:林若悠',
            enabled: true,
            keys: ['林若悠'],
            content: '**姓名**：林若悠\n**境界**：玄仙初期',
          },
        ],
      },
    },
  };

  const result = buildCharacterData(
    source,
    {
      v49: { 林若悠: 'old.png' },
      v50: { 林若悠: 'new.png' },
      v51: { 林若悠: 'fresh.png' },
    },
    new Date('2026-06-08T00:00:00.000Z'),
    {},
    'v50',
  );

  expect(result.sourceVersion).toBe('v50');
  expect(result.stats.imageCount49).toBe(1);
  expect(result.stats.imageCount50).toBe(1);
  expect(result.stats.imageCount51).toBe(1);
  expect(result.stats.missingImageCount).toBe(0);
  expect(result.characters[0]?.images).toEqual({ v49: '', v50: 'new.png', v51: '' });
});

it('parses legacy overrides as all-version overrides', () => {
  const parsed = parseVersionedCharacterOverlayMap(
    {
      苏媚: { affiliations: ['合欢宗', '南梁古国'] },
    },
    'test overrides',
  );

  expect(parsed.all).toEqual({
    苏媚: { affiliations: ['合欢宗', '南梁古国'] },
  });
  expect(parsed.versions).toEqual({});
});

it('merges all-version and concrete-version overrides with concrete taking priority', () => {
  const parsed = parseVersionedCharacterOverlayMap(
    {
      $all: {
        林若悠: { gender: '女', realm: '玄仙初期' },
      },
      v49: {
        林若悠: { realm: '金仙初期' },
      },
    },
    'test overrides',
  );

  expect(resolveCharacterOverlaysForVersion({}, parsed, 'v49')).toEqual({
    林若悠: { gender: '女', realm: '金仙初期' },
  });
});

it('rejects latest as an override bucket', () => {
  expect(() =>
    parseVersionedCharacterOverlayMap(
      {
        latest: {
          林若悠: { realm: '玄仙初期' },
        },
      },
      'test overrides',
    ),
  ).toThrow('test overrides.latest is not supported');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm exec vitest run scripts/data-cleaner.test.ts`

Expected: FAIL because `parseVersionedCharacterOverlayMap` and `resolveCharacterOverlaysForVersion` are not exported, and `buildCharacterData` still accepts separate image maps.

- [ ] **Step 3: Update `scripts/data-cleaner.ts` imports and helper types**

At the top of `scripts/data-cleaner.ts`, replace `IMAGE_VERSIONS` and `SourceVersion` imports with:

```ts
import {
  CONCRETE_VERSION_KEYS,
  resolveConcreteVersionKey,
  type ConcreteVersionKey,
  type VersionKey,
} from '../shared/version';
```

Add these types near the existing `ImageMap` type:

```ts
type ImageMap = Record<string, string>;
type ImageMapsByVersion = Record<ConcreteVersionKey, ImageMap>;
type AffiliationMap = Record<string, string[]>;

export interface VersionedCharacterOverlayMap {
  all: CharacterOverlayMap;
  versions: Partial<Record<ConcreteVersionKey, CharacterOverlayMap>>;
}
```

- [ ] **Step 4: Change `buildCharacterData` and `parseCharacterEntry` signatures**

Replace `buildCharacterData` with this shape:

```ts
export function buildCharacterData(
  source: unknown,
  imagesByVersion: ImageMapsByVersion,
  now = new Date(),
  overlays: CharacterOverlayMap = {},
  sourceVersion: VersionKey = 'v50',
): CharacterData {
  const entries = ((source as RawSource).data?.character_book?.entries ?? []) as RawEntry[];
  const concreteVersion = resolveConcreteVersionKey(sourceVersion);
  const affiliationMap = extractAffiliationMap(entries);
  const knownFactions = extractKnownFactions(entries);
  const characterEntries = entries.filter(isCharacterEntry);
  const characters = characterEntries
    .map((entry) => parseCharacterEntry(entry, imagesByVersion, affiliationMap, knownFactions, concreteVersion))
    .map((character) => applyCharacterOverlay(character, overlays))
    .filter((character) => character.name)
    .sort((a, b) => a.id - b.id);

  return {
    schemaVersion: 1,
    sourceVersion,
    generatedAt: now.toISOString(),
    stats: {
      sourceEntries: entries.length,
      characterCount: characters.length,
      imageCount49: Object.keys(imagesByVersion.v49).length,
      imageCount50: Object.keys(imagesByVersion.v50).length,
      imageCount51: Object.keys(imagesByVersion.v51).length,
      excludedEntries: entries.length - characters.length,
      namelessCount: characterEntries.length - characters.length,
      missingGenderCount: characters.filter((character) => character.gender === '未知').length,
      missingRealmCount: characters.filter((character) => character.realmTier === '未知').length,
      missingImageCount: characters.filter((character) => !character.images[concreteVersion]).length,
    },
    characters,
  };
}
```

Replace the `parseCharacterEntry` image parameters with:

```ts
export function parseCharacterEntry(
  entry: RawEntry,
  imagesByVersion: ImageMapsByVersion,
  affiliationMap: AffiliationMap = {},
  knownFactions: string[] = [],
  selectedVersion: ConcreteVersionKey = 'v50',
): CharacterRecord {
  const content = normalizeText(entry.content ?? '');
  const fields = extractFields(content);
  const comment = normalizeInlineText(entry.comment ?? '');
  const keys = (entry.keys ?? []).map(normalizeInlineText).filter(Boolean);
  const name = pickName(fields, comment, keys, content);
  const aliases = uniqueStrings([
    ...keys.filter((key) => key !== name),
    ...((fields['别名'] ?? []).flatMap(splitAliases).filter((alias) => alias !== name)),
  ]);
  const realm = firstNonEmpty(fields['境界']);
  const rawAffiliation = firstNonEmpty(fields['宗门/势力']);
  const mappedAffiliations = affiliationMap[name] ?? [];
  const rawAffiliations = cleanupAffiliations(rawAffiliation, knownFactions);
  const affiliations = uniqueStrings([
    ...(mappedAffiliations.length > 0 ? rawAffiliations.filter((affiliation) => isKnownAffiliation(affiliation, knownFactions)) : rawAffiliations),
    ...mappedAffiliations,
  ]);
  const affiliation = formatAffiliations(affiliations);
  const images: CharacterImages = { v49: '', v50: '', v51: '' };
  images[selectedVersion] = imagesByVersion[selectedVersion][name] ?? '';

  return {
    id: entry.id ?? -1,
    name,
    aliases,
    enabled: entry.enabled !== false,
    sourceComment: comment,
    affiliation,
    affiliations,
    gender: normalizeGender(firstNonEmpty(fields['性别'])),
    world: normalizeWorld(firstNonEmpty(fields['世界']), comment, realm, content),
    realm,
    realmTier: normalizeRealmTier(realm),
    rawText: content,
    images,
  };
}
```

- [ ] **Step 5: Add versioned override parsing**

Add these functions after `parseCharacterOverlayMap`:

```ts
const overlayBucketKeys = new Set(['$all', ...CONCRETE_VERSION_KEYS]);

export function parseVersionedCharacterOverlayMap(value: unknown, label = 'character overlay'): VersionedCharacterOverlayMap {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object keyed by character name or version bucket`);
  }

  if ('latest' in value) {
    throw new Error(`${label}.latest is not supported; use ${CONCRETE_VERSION_KEYS.join(', ')} or $all`);
  }

  const entries = Object.entries(value);
  const hasBucket = entries.some(([key]) => overlayBucketKeys.has(key));
  if (!hasBucket) {
    return {
      all: parseCharacterOverlayMap(value, label),
      versions: {},
    };
  }

  const looseAll: Record<string, unknown> = {};
  const versions: Partial<Record<ConcreteVersionKey, CharacterOverlayMap>> = {};
  let all: CharacterOverlayMap = {};

  for (const [key, bucket] of entries) {
    if (key === '$all') {
      all = mergeCharacterOverlayMaps(all, parseCharacterOverlayMap(bucket, `${label}.$all`));
      continue;
    }

    if (CONCRETE_VERSION_KEYS.includes(key as ConcreteVersionKey)) {
      const version = key as ConcreteVersionKey;
      versions[version] = parseCharacterOverlayMap(bucket, `${label}.${version}`);
      continue;
    }

    looseAll[key] = bucket;
  }

  return {
    all: mergeCharacterOverlayMaps(all, parseCharacterOverlayMap(looseAll, `${label}.$all`)),
    versions,
  };
}

export function resolveCharacterOverlaysForVersion(
  referenceOverlays: CharacterOverlayMap,
  manualOverlays: VersionedCharacterOverlayMap,
  version: ConcreteVersionKey,
): CharacterOverlayMap {
  return mergeCharacterOverlayMaps(
    referenceOverlays,
    manualOverlays.all,
    manualOverlays.versions[version] ?? {},
  );
}
```

- [ ] **Step 6: Update overlay image parsing loop**

In `parseOverlayImages`, replace the loop with:

```ts
  for (const version of CONCRETE_VERSION_KEYS) {
    if (version in value) {
      images[version] = readOverlayString(value[version], `${label}.${version}`);
    }
  }
```

- [ ] **Step 7: Run data-cleaner tests**

Run: `pnpm exec vitest run scripts/data-cleaner.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add scripts/data-cleaner.ts scripts/data-cleaner.test.ts
git commit -m "feat(data): support versioned overlays"
```

## Task 3: Version Matrix Build

**Files:**
- Modify: `scripts/build-data.ts`
- Modify: `scripts/build-data.test.ts`
- Modify: `scripts/build-data.integration.test.ts`
- Generate: `public/data/v49.json`
- Generate: `public/data/v50.json`
- Generate: `public/data/v51.json`
- Modify: `public/data.json`

- [ ] **Step 1: Add failing build path tests**

In `scripts/build-data.test.ts`, add imports and tests:

```ts
import path from 'node:path';
import { CONCRETE_VERSION_KEYS } from '../shared/version';
import { getOutputPathForVersion, getSourcePathForVersion, mergeImageMapsWithPriority, selectLatestIsoTimestamp } from './build-data';
```

Append:

```ts
describe('versioned build paths', () => {
  it('maps concrete versions to source json paths', () => {
    expect(CONCRETE_VERSION_KEYS.map(getSourcePathForVersion).map((item) => path.basename(item))).toEqual([
      '《道渊》4.9版本.json',
      '《道渊》5.0版本.json',
      '《道渊》5.1版本.json',
    ]);
  });

  it('maps latest and concrete versions to public output paths', () => {
    expect(getOutputPathForVersion('latest').replaceAll(path.sep, '/')).toMatch(/public\/data\.json$/);
    expect(getOutputPathForVersion('v49').replaceAll(path.sep, '/')).toMatch(/public\/data\/v49\.json$/);
    expect(getOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(/public\/data\/v51\.json$/);
  });

  it('merges image maps with later maps taking priority', () => {
    expect(mergeImageMapsWithPriority({ 林若悠: 'html.png', 乔梦玉: 'html-qiao.png' }, { 林若悠: 'json.png' })).toEqual({
      林若悠: 'json.png',
      乔梦玉: 'html-qiao.png',
    });
  });
});
```

- [ ] **Step 2: Run build-data unit tests to verify failure**

Run: `pnpm exec vitest run scripts/build-data.test.ts`

Expected: FAIL because the exported version path helpers do not exist.

- [ ] **Step 3: Refactor `scripts/build-data.ts` around shared versions**

Replace the single-source constants with:

```ts
import {
  CONCRETE_VERSION_KEYS,
  LATEST_CONCRETE_VERSION,
  LATEST_VERSION_KEY,
  dataPathForVersion,
  resolveConcreteVersionKey,
  type ConcreteVersionKey,
  type VersionKey,
} from '../shared/version';

const root = process.cwd();
const sourceJsonPaths = {
  v49: path.join(root, 'data/《道渊》4.9版本.json'),
  v50: path.join(root, 'data/《道渊》5.0版本.json'),
  v51: path.join(root, 'data/《道渊》5.1版本.json'),
} as const satisfies Record<ConcreteVersionKey, string>;
const referenceHtmlPath = path.join(root, 'html/道渊4.9人物小全.html');
const manualOverlayPath = path.join(root, 'data/character-overrides.json');

export function getSourcePathForVersion(version: ConcreteVersionKey): string {
  return sourceJsonPaths[version];
}

export function getOutputPathForVersion(version: VersionKey): string {
  return path.join(root, 'public', dataPathForVersion(version));
}

export function mergeImageMapsWithPriority(...maps: Array<Record<string, string>>): Record<string, string> {
  return Object.assign({}, ...maps);
}
```

Update the data-cleaner imports to:

```ts
import {
  buildCharacterData,
  extractImageMapFromDeclaration,
  extractReferenceCharacterOverlays,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type CharacterOverlayMap,
  type VersionedCharacterOverlayMap,
} from './data-cleaner';
```

- [ ] **Step 4: Add build helpers in `scripts/build-data.ts`**

Add these helpers after `getGeneratedAtForSourceFiles`:

```ts
function readOptionalVersionedCharacterOverlay(pathname: string): VersionedCharacterOverlayMap {
  if (!fs.existsSync(pathname)) return { all: {}, versions: {} };
  return parseVersionedCharacterOverlayMap(readJson(pathname), path.relative(root, pathname));
}

function writeCharacterData(version: VersionKey, data: unknown) {
  const outputPath = getOutputPathForVersion(version);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function logDataSummary(version: VersionKey, data: ReturnType<typeof buildCharacterData>, overlays: CharacterOverlayMap) {
  const missingRealm = data.characters.filter((item) => item.realmTier === '未知').map((item) => item.name);
  const missingGender = data.characters.filter((item) => item.gender === '未知').map((item) => item.name);
  const concreteVersion = resolveConcreteVersionKey(version);
  const missingImage = data.characters.filter((item) => !item.images[concreteVersion]).map((item) => item.name);

  console.log(`[data:${version}] source entries: ${data.stats.sourceEntries}`);
  console.log(`[data:${version}] characters: ${data.stats.characterCount}`);
  console.log(`[data:${version}] excluded entries: ${data.stats.excludedEntries}`);
  console.log(`[data:${version}] 4.9 images: ${data.stats.imageCount49}`);
  console.log(`[data:${version}] 5.0 images: ${data.stats.imageCount50}`);
  console.log(`[data:${version}] 5.1 images: ${data.stats.imageCount51}`);
  console.log(`[data:${version}] overlay entries: ${Object.keys(overlays).length}`);
  console.log(`[data:${version}] missing gender (${missingGender.length}): ${missingGender.join('、') || 'none'}`);
  console.log(`[data:${version}] missing realm (${missingRealm.length}): ${missingRealm.join('、') || 'none'}`);
  console.log(`[data:${version}] missing image (${missingImage.length}): ${missingImage.join('、') || 'none'}`);
  console.log(`[data:${version}] wrote ${path.relative(root, getOutputPathForVersion(version))}`);
}
```

- [ ] **Step 5: Replace `main()` with version matrix generation**

Replace `main()` with:

```ts
function main() {
  const sources = Object.fromEntries(
    CONCRETE_VERSION_KEYS.map((version) => [version, readJson(sourceJsonPaths[version])]),
  ) as Record<ConcreteVersionKey, unknown>;
  const html = fs.readFileSync(referenceHtmlPath, 'utf8');
  const htmlImages49 = extractImageMapFromDeclaration(html, 'characters');
  const mvuImages = Object.fromEntries(
    CONCRETE_VERSION_KEYS.map((version) => {
      const script = getMvuStatusScript(sources[version]);
      return [version, extractImageMapFromDeclaration(script, 'charPortraits')];
    }),
  ) as Record<ConcreteVersionKey, Record<string, string>>;
  const referenceOverlays = extractReferenceCharacterOverlays(html);
  const manualOverlays = readOptionalVersionedCharacterOverlay(manualOverlayPath);
  const generatedAtSourceFiles = [
    ...CONCRETE_VERSION_KEYS.map((version) => sourceJsonPaths[version]),
    referenceHtmlPath,
    ...(fs.existsSync(manualOverlayPath) && isGitTrackedSourceFile(manualOverlayPath) ? [manualOverlayPath] : []),
  ];
  const generatedAt = getGeneratedAtForSourceFiles(generatedAtSourceFiles);

  for (const version of CONCRETE_VERSION_KEYS) {
    const imageMaps = {
      v49: version === 'v49' ? mergeImageMapsWithPriority(htmlImages49, mvuImages.v49) : {},
      v50: version === 'v50' ? mvuImages.v50 : {},
      v51: version === 'v51' ? mvuImages.v51 : {},
    };
    const overlays = resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, version);
    const data = buildCharacterData(sources[version], imageMaps, generatedAt, overlays, version);
    writeCharacterData(version, data);
    logDataSummary(version, data, overlays);
  }

  const latestVersion = LATEST_CONCRETE_VERSION;
  const latestImageMaps = {
    v49: {},
    v50: {},
    v51: latestVersion === 'v51' ? mvuImages.v51 : {},
  };
  const latestOverlays = resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, latestVersion);
  const latestData = buildCharacterData(sources[latestVersion], latestImageMaps, generatedAt, latestOverlays, LATEST_VERSION_KEY);
  writeCharacterData(LATEST_VERSION_KEY, latestData);
  logDataSummary(LATEST_VERSION_KEY, latestData, latestOverlays);
}
```

If `LATEST_CONCRETE_VERSION` changes later, replace `latestImageMaps` with a small helper that sets only `[latestVersion]`; for the current `v51` target, the literal object above keeps the first change direct.

- [ ] **Step 6: Update real-data integration test**

In `scripts/build-data.integration.test.ts`, add `v49` source reading and call the new signature:

```ts
const source49JsonPath = path.join(root, 'data/《道渊》4.9版本.json');
```

Inside the test, build `v49`, `v50`, and `v51` data:

```ts
const source49 = JSON.parse(fs.readFileSync(source49JsonPath, 'utf8')) as unknown;
const source50 = JSON.parse(fs.readFileSync(source50JsonPath, 'utf8')) as unknown;
const source51 = JSON.parse(fs.readFileSync(sourceJsonPath, 'utf8')) as unknown;
const html = fs.readFileSync(referenceHtmlPath, 'utf8');
const images49Html = extractImageMapFromDeclaration(html, 'characters');
const images49Json = extractImageMapFromDeclaration(
  (source49 as any).data.extensions.regex_scripts.find((script: any) => script.scriptName === 'MVU状态栏').replaceString,
  'charPortraits',
);
const images50 = extractImageMapFromDeclaration(
  (source50 as any).data.extensions.regex_scripts.find((script: any) => script.scriptName === 'MVU状态栏').replaceString,
  'charPortraits',
);
const images51 = extractImageMapFromDeclaration(
  (source51 as any).data.extensions.regex_scripts.find((script: any) => script.scriptName === 'MVU状态栏').replaceString,
  'charPortraits',
);
const manualOverlays = parseVersionedCharacterOverlayMap(JSON.parse(fs.readFileSync(manualOverlayPath, 'utf8')) as unknown, 'data/character-overrides.json');
const referenceOverlays = extractReferenceCharacterOverlays(html);
const data49 = buildCharacterData(
  source49,
  { v49: { ...images49Html, ...images49Json }, v50: {}, v51: {} },
  new Date('2026-06-08T00:00:00.000Z'),
  resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v49'),
  'v49',
);
const data50 = buildCharacterData(
  source50,
  { v49: {}, v50: images50, v51: {} },
  new Date('2026-06-08T00:00:00.000Z'),
  resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v50'),
  'v50',
);
const data51 = buildCharacterData(
  source51,
  { v49: {}, v50: {}, v51: images51 },
  new Date('2026-06-08T00:00:00.000Z'),
  resolveCharacterOverlaysForVersion(referenceOverlays, manualOverlays, 'v51'),
  'v51',
);

expect(data49.sourceVersion).toBe('v49');
expect(data50.sourceVersion).toBe('v50');
expect(data51.sourceVersion).toBe('v51');
expect(data49.characters.length).toBeGreaterThanOrEqual(140);
expect(data50.characters.length).toBeGreaterThanOrEqual(140);
expect(data51.characters.length).toBeGreaterThanOrEqual(140);
expect(data49.characters.find((item) => item.name === '林若悠')?.images.v49).toContain('https://');
expect(data50.characters.find((item) => item.name === '林若悠')?.images.v50).toContain('https://');
expect(data51.characters.find((item) => item.name === '林若悠')?.images.v51).toContain('https://');
```

Keep the existing affiliation assertions against `data51`.

- [ ] **Step 7: Run build-data tests**

Run: `pnpm exec vitest run scripts/build-data.test.ts scripts/data-cleaner.test.ts scripts/build-data.integration.test.ts`

Expected: PASS.

- [ ] **Step 8: Generate public data files**

Run: `pnpm build:data`

Expected output includes all four writes:

```text
[data:v49] wrote public/data/v49.json
[data:v50] wrote public/data/v50.json
[data:v51] wrote public/data/v51.json
[data:latest] wrote public/data.json
```

- [ ] **Step 9: Audit generated data**

Run this command:

```bash
node - <<'NODE'
const fs = require('fs');
for (const file of ['public/data/v49.json', 'public/data/v50.json', 'public/data/v51.json', 'public/data.json']) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const version = file === 'public/data.json' ? 'latest' : file.match(/v\d+\.json$/)[0].replace('.json', '');
  const concrete = version === 'latest' ? 'v51' : version;
  const missing = data.characters.filter((item) => !item.images[concrete]).length;
  console.log(file, data.sourceVersion, data.characters.length, 'missing-current-image', missing);
}
NODE
```

Expected: four lines; `public/data.json latest ...`, and the three concrete files use their filename versions.

- [ ] **Step 10: Commit**

```bash
git add scripts/build-data.ts scripts/build-data.test.ts scripts/build-data.integration.test.ts public/data.json public/data/v49.json public/data/v50.json public/data/v51.json
git commit -m "feat(data): generate versioned data files"
```

## Task 4: Frontend Version Loading

**Files:**
- Modify: `src/data/loadCharacterData.ts`
- Modify: `src/data/loadCharacterData.test.ts`
- Modify: `src/domain/share.ts`

- [ ] **Step 1: Write failing loader tests**

Replace `validData.sourceVersion` in `src/data/loadCharacterData.test.ts` with `'latest'`, and update/add these tests:

```ts
it('loads latest character data by default', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => validData,
    })),
  );

  await expect(loadCharacterData()).resolves.toMatchObject({ schemaVersion: 1, sourceVersion: 'latest' });
});

it('loads concrete version data from the document base', async () => {
  const base = document.createElement('base');
  base.href = 'https://example.test/gallery/';
  document.head.append(base);
  const fetchMock = vi.fn(async (_input: string | URL) => ({
    ok: true,
    json: async () => ({ ...validData, sourceVersion: 'v49' }),
  }));
  vi.stubGlobal('fetch', fetchMock);

  await loadCharacterData('v49');

  expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://example.test/gallery/data/v49.json');
});

it('throws a readable error when a versioned fetch fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
  await expect(loadCharacterData('v49')).rejects.toThrow('无法加载 data/v49.json: 404');
});
```

- [ ] **Step 2: Run loader tests to verify failure**

Run: `pnpm exec vitest run src/data/loadCharacterData.test.ts`

Expected: FAIL because `loadCharacterData` does not accept a version and still validates old source versions.

- [ ] **Step 3: Implement versioned loader**

Replace `src/data/loadCharacterData.ts` with:

```ts
import { dataPathForVersion, normalizeVersionKey, type VersionKey } from '../../shared/version';
import type { CharacterData } from '../domain/character';

export async function loadCharacterData(version: VersionKey = 'latest'): Promise<CharacterData> {
  const dataPath = dataPathForVersion(version);
  const response = await fetch(new URL(dataPath, document.baseURI).toString());
  if (!response.ok) {
    throw new Error(`无法加载 ${dataPath}: ${response.status}`);
  }

  const data = (await response.json()) as CharacterData;
  if (
    data.schemaVersion !== 1 ||
    normalizeVersionKey(data.sourceVersion) !== version ||
    !Array.isArray(data.characters)
  ) {
    throw new Error(`${dataPath} 格式不正确`);
  }

  return data;
}
```

- [ ] **Step 4: Update share landing payload parsing**

In `src/domain/share.ts`, replace character version imports with:

```ts
import { normalizeVersionKey, type VersionKey } from '../../shared/version';
```

Update the payload type and parser:

```ts
export type ShareLandingPayload = {
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  message?: string;
  fragment?: string;
};
```

```ts
  const version = normalizeVersionKey(payload.version);
```

- [ ] **Step 5: Run frontend loader tests**

Run: `pnpm exec vitest run src/data/loadCharacterData.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit frontend loading foundation**

```bash
git add src/data/loadCharacterData.ts src/data/loadCharacterData.test.ts src/domain/share.ts
git commit -m "feat(frontend): load data by version"
```

## Task 5: Version Selector and Share Props

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx`
- Modify: `src/components/FilterPanel.tsx`
- Modify: `src/components/CharacterCard.tsx`
- Modify: `src/components/CharacterModal.tsx`
- Modify: `src/components/ShareButton.tsx`
- Modify: `src/components/ShareButton.test.tsx`

- [ ] **Step 1: Add failing App and share component expectations**

In `src/App.test.tsx`, rename local helpers and the storage key:

```ts
const VERSION_KEY = 'daoyuan_character_gallery_version';

function getVersionCombobox(): HTMLElement {
  return screen.getByRole('combobox', { name: '版本' });
}

async function selectVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getVersionCombobox());
  await user.click(await screen.findByRole('option', { name: label }));
}
```

Update `mockData.sourceVersion` to `'latest'`. Add version-specific data fixtures:

```ts
const mockV49Data = {
  ...mockData,
  sourceVersion: 'v49',
  characters: [
    {
      ...mockData.characters[0],
      rawText: '4.9 林若悠设定',
      images: { v49: 'old-lin.png', v50: '', v51: '' },
    },
  ],
};
```

Update the default `fetch` mock to return by URL:

```ts
vi.stubGlobal(
  'fetch',
  vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/data/v49.json')) {
      return { ok: true, json: async () => mockV49Data } as Response;
    }
    return { ok: true, json: async () => mockData } as Response;
  }),
);
```

Replace the old image fallback test with:

```ts
it('loads latest by default and concrete data when the version changes', async () => {
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByText('林若悠')).toBeInTheDocument();
  expect(getVersionCombobox()).toHaveTextContent('最新');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\.json$/));

  await selectVersion(user, '4.9');

  expect(await screen.findByText('4.9 林若悠设定')).toBeInTheDocument();
  expect(getVersionCombobox()).toHaveTextContent('4.9');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
});

it('uses a direct share version before local storage', async () => {
  window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
  window.history.pushState(
    {},
    '',
    '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
  );

  render(<App />);

  expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  expect(getVersionCombobox()).toHaveTextContent('4.9');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
});
```

In `src/components/ShareButton.test.tsx`, rename props in render calls:

```tsx
render(<ShareButton characterName="苏媚" version="v50" />);
```

```tsx
<ShareButton
  characterName="林若悠"
  fragment={'## 角色信息\n- 功法/能力：空明幻体'}
  version="v49"
  triggerLabel="分享选中设定片段"
  dialogTitle="分享 林若悠 的设定片段"
/>
```

In `src/App.test.tsx`, ensure selector assertions use `最新`, `5.1`, `5.0`, and `4.9` as visible options.

- [ ] **Step 2: Run component tests to verify failure**

Run: `pnpm exec vitest run src/components/ShareButton.test.tsx src/App.test.tsx`

Expected: FAIL because `App` still stores `IMAGE_VERSION_KEY`, components still use `imageVersion` prop names, and no `latest` option exists.

- [ ] **Step 3: Update `src/App.tsx` imports and version state**

Replace version imports with:

```ts
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '../shared/version';
```

Rename constants and sanitizer:

```ts
const VERSION_KEY = 'daoyuan_character_gallery_version';

function sanitizeVersion(value: unknown): VersionKey {
  return normalizeVersionKey(value) ?? DEFAULT_VERSION_KEY;
}
```

Replace `storedImageVersion` state with:

```ts
const [storedVersion, setStoredVersion] = useLocalStorageState<unknown>(VERSION_KEY, DEFAULT_VERSION_KEY);
const version = useMemo(() => sanitizeVersion(storedVersion), [storedVersion]);
```

Use this sync effect:

```ts
useEffect(() => {
  if (storedVersion !== version) setStoredVersion(version);
}, [setStoredVersion, storedVersion, version]);
```

- [ ] **Step 4: Update App boot and version loading flow**

Replace the existing boot `useEffect` with:

```ts
useEffect(() => {
  let cancelled = false;
  const params = readBootShareParams();

  async function boot() {
    setError('');
    setData(null);

    const landingResolution = await resolveShareLandingPayload(params);
    if (cancelled) return;

    const landingPayload = landingResolution.payload;
    const requestedVersion = landingPayload?.version ?? normalizeVersionKey(params.get('version'));
    if (requestedVersion && requestedVersion !== version) {
      setStoredVersion(requestedVersion);
      return;
    }

    const nextData = await loadCharacterData(version);
    if (cancelled) return;

    if (landingResolution.expired) {
      setShareToastMessage(SHARE_EXPIRED_TOAST);
    }

    let charToSelect: CharacterRecord | null = null;
    let shareLandingToSet: ShareLandingPayload | null = null;

    if (landingPayload) {
      const char = nextData.characters.find((c) => c.name === landingPayload.name || c.aliases.includes(landingPayload.name));
      if (char) {
        charToSelect = char;
        if (hasVisibleShareContent(landingPayload)) {
          shareLandingToSet = { ...landingPayload, name: char.name };
        }
      }
    }

    setData(nextData);
    setSelected(charToSelect);
    setShareLanding(shareLandingToSet);
    clearBootShareParams();
  }

  boot().catch((reason: unknown) => {
    if (!cancelled) setError(reason instanceof Error ? reason.message : '人物数据加载失败');
  });

  return () => {
    cancelled = true;
  };
}, [setStoredVersion, version]);
```

Add a manual version change handler:

```ts
function changeVersion(nextVersion: VersionKey) {
  setShareLanding(null);
  setSelected(null);
  setData(null);
  setStoredVersion(nextVersion);
}
```

- [ ] **Step 5: Update `FilterPanel` version selector**

In `src/components/FilterPanel.tsx`, import shared versions:

```ts
import { VERSION_KEYS, VERSION_LABELS, type VersionKey } from '../../shared/version';
```

Rename props:

```ts
version: VersionKey;
onVersionChange: (value: VersionKey) => void;
```

Replace the label map and selector with:

```tsx
export function VersionControl({ version, onVersionChange }: { version: VersionKey; onVersionChange: (value: VersionKey) => void }) {
  const labelId = useId();
  const selectId = useId();

  return (
    <div className="image-version-control">
      <label className="control-heading" htmlFor={selectId} id={labelId}>
        <Image aria-hidden="true" />
        <span>版本</span>
      </label>
      <Select
        value={version}
        onValueChange={(value) => {
          onVersionChange(value as VersionKey);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="image-version-select" size="sm">
          <SelectValue>{VERSION_LABELS[version]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {VERSION_KEYS.map((item) => (
              <SelectItem key={item} value={item}>
                {VERSION_LABELS[item]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
```

Keep CSS class names unchanged in this task to avoid unrelated styling changes. The existing CSS uses `rem` values and no new mobile CSS is required.

- [ ] **Step 6: Update card, modal, and share prop types**

In `CharacterCard.tsx`, `CharacterModal.tsx`, and `ShareButton.tsx`, replace `ImageVersion` imports with:

```ts
import type { VersionKey } from '../../shared/version';
```

Use prop names:

```ts
version: VersionKey;
```

In `ShareButton.tsx`, send:

```ts
body: JSON.stringify({
  name: characterName,
  version,
  ...(trimmedFragment ? {} : { rev: 1 }),
  ...(trimmedMessage ? { message: trimmedMessage } : {}),
  ...(trimmedFragment ? { rev: 2, fragment: trimmedFragment } : {}),
}),
```

In `CharacterModal.tsx`, pass `version={version}` to nested `ShareButton` instances.

- [ ] **Step 7: Update `App.tsx` component imports and props**

Change:

```ts
import { FilterPanel, VersionControl } from './components/FilterPanel';
```

Use:

```tsx
<VersionControl version={version} onVersionChange={changeVersion} />
```

Pass `version={version}` and `onVersionChange={changeVersion}` to `FilterPanel`, and `version={version}` to `CharacterCard` and `CharacterModal`.

- [ ] **Step 8: Run component and App tests**

Run: `pnpm exec vitest run src/components/ShareButton.test.tsx src/App.test.tsx`

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/components/FilterPanel.tsx src/components/CharacterCard.tsx src/components/CharacterModal.tsx src/components/ShareButton.tsx src/components/ShareButton.test.tsx src/App.tsx src/App.test.tsx
git commit -m "feat(ui): bind selector to data version"
```

## Task 6: Share API Versioned Data

**Files:**
- Modify: `api/share-store.ts`
- Modify: `api/share.ts`
- Modify: `scripts/share-shortlink.test.ts`

- [ ] **Step 1: Add failing share API tests**

In `scripts/share-shortlink.test.ts`, add tests:

```ts
it('persists latest short links as the current concrete version', async () => {
  const shareModule = await import('../api/share');
  const { records, store } = createMemoryStore();
  const handlers = (shareModule as any).createShareHandlers({
    createId: () => 'latest123',
    now: () => new Date('2026-06-10T00:00:00.000Z'),
    store,
  });

  const response = await handlers.POST(
    new Request('https://example.test/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '林若悠', version: 'latest' }),
    }),
  );

  expect(response.status).toBe(201);
  expect(records.get('share:latest123')?.payload).toMatchObject({
    schemaVersion: 1,
    name: '林若悠',
    version: 'v51',
  });
});

it('returns the legacy concrete version for stored payloads without a version', async () => {
  const shareModule = await import('../api/share');
  const { records, store } = createMemoryStore();
  records.set('share:legacy123', {
    ttlSeconds: 60 * 60 * 24 * 30,
    payload: {
      schemaVersion: 1,
      name: '林若悠',
      createdAt: '2026-06-10T00:00:00.000Z',
    },
  });
  const handlers = (shareModule as any).createShareHandlers({ store });

  const response = await handlers.GET(new Request('https://example.test/api/share?id=legacy123&format=json'));
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({
    name: '林若悠',
    version: 'v51',
  });
});

it('passes direct latest long links through to OG and landing parameters', async () => {
  const shareModule = await import('../api/share');
  const { store } = createMemoryStore();
  const handlers = (shareModule as any).createShareHandlers({ store });

  const response = await handlers.GET(new Request('https://example.test/share?name=林若悠&version=latest'));
  const html = await response.text();

  expect(response.status).toBe(200);
  expect(html).toContain('version=latest');
  expect(html).toContain('https://example.test/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&amp;version=latest&amp;rev=1');
});
```

- [ ] **Step 2: Run share tests to verify failure**

Run: `pnpm exec vitest run scripts/share-shortlink.test.ts`

Expected: FAIL because `latest` is rejected and `api/share.ts` reads only `public/data.json`.

- [ ] **Step 3: Update `api/share-store.ts`**

Replace version imports:

```ts
import { normalizeVersionKey, type VersionKey } from '../shared/version';
```

Update `SharePayload`:

```ts
export type SharePayload = {
  schemaVersion: 1;
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  message?: string;
  fragment?: string;
  createdAt: string;
};
```

Update payload validation:

```ts
    (payload.version === undefined || normalizeVersionKey(payload.version) !== undefined) &&
```

- [ ] **Step 4: Update `api/share.ts` data imports and helpers**

Replace the single data import with:

```ts
import latestData from '../public/data.json';
import data49 from '../public/data/v49.json';
import data50 from '../public/data/v50.json';
import data51 from '../public/data/v51.json';
import {
  LEGACY_SHARE_VERSION_KEY,
  dataPathForVersion,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
  type VersionKey,
} from '../shared/version';
```

Add helpers near constants:

```ts
const characterDataByVersion = {
  latest: latestData,
  v49: data49,
  v50: data50,
  v51: data51,
} as const satisfies Record<VersionKey, CharacterData>;

function dataForVersion(version: VersionKey): CharacterData {
  return characterDataByVersion[version] as CharacterData;
}

function payloadVersion(payload: SharePayload): VersionKey {
  return payload.version ?? LEGACY_SHARE_VERSION_KEY;
}

function persistedShareVersion(version: VersionKey): VersionKey {
  return resolveConcreteVersionKey(version);
}

function findCharacter(data: CharacterData, name: string): CharacterRecord | undefined {
  return data.characters.find((c: CharacterRecord) => c.name === name || c.aliases.includes(name));
}
```

Remove the old `characterData` constant and old single-argument `findCharacter`.

- [ ] **Step 5: Use request and payload versions in share handlers**

In `POST`, replace version and character lookup with:

```ts
const version = versionKeyOrDefault(body.version);
const characterData = dataForVersion(version);
const character = findCharacter(characterData, name);
```

Store concrete versions:

```ts
const payload: SharePayload = {
  schemaVersion: 1,
  name: character.name,
  version: persistedShareVersion(version),
  ...(rev ? { rev } : {}),
  ...(message ? { message } : {}),
  ...(fragment ? { fragment } : {}),
  createdAt: now().toISOString(),
};
```

In share-id `GET`, derive version before lookup:

```ts
const version = payloadVersion(payload);
const character = findCharacter(dataForVersion(version), payload.name);
```

For JSON responses, always include:

```ts
version,
```

For direct long links, use:

```ts
const rawVersion = normalizeVersionKey(getQueryParam(request, 'version'));
const version = rawVersion ?? 'latest';
const character = findCharacter(dataForVersion(version), name);
```

Pass `version` to `buildShareResponse`. Keep direct `latest` as `latest`; only persisted short links resolve latest to concrete.

- [ ] **Step 6: Run share tests**

Run: `pnpm exec vitest run scripts/share-shortlink.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add api/share-store.ts api/share.ts scripts/share-shortlink.test.ts
git commit -m "feat(share): resolve links by version"
```

## Task 7: OG Versioned Data

**Files:**
- Modify: `api/og.tsx`
- Modify: `scripts/og-layout.test.ts`
- Modify: `scripts/api-module-format.test.ts`

- [ ] **Step 1: Add failing OG tests**

In `scripts/og-layout.test.ts`, add this test:

```ts
it('renders direct latest OG requests against latest data', async () => {
  const rendered: unknown[] = [];
  class FakeImageResponse extends Response {
    constructor(element: unknown) {
      rendered.push(element);
      super('image');
    }
  }

  const handler = __ogLayoutForTest.createOgHandler({
    store: {
      async get() {
        return null;
      },
    },
    loadImageResponse: async () => FakeImageResponse,
  });

  const response = await handler.GET(new Request('https://example.test/api/og?name=林若悠&version=latest'));
  const renderedText = collectText(rendered[0]);

  expect(response.status).toBe(200);
  expect(renderedText).toContain('林若悠');
});
```

Add another test:

```ts
it('uses the legacy concrete version when a stored share payload has no version', async () => {
  const rendered: unknown[] = [];
  class FakeImageResponse extends Response {
    constructor(element: unknown) {
      rendered.push(element);
      super('image');
    }
  }

  const handler = __ogLayoutForTest.createOgHandler({
    store: {
      async get() {
        return {
          schemaVersion: 1,
          name: '林若悠',
          createdAt: '2026-06-10T00:00:00.000Z',
        };
      },
    },
    loadImageResponse: async () => FakeImageResponse,
  });

  const response = await handler.GET(new Request('https://example.test/api/og?share=legacy123'));
  const renderedText = collectText(rendered[0]);

  expect(response.status).toBe(200);
  expect(renderedText).toContain('林若悠');
});
```

- [ ] **Step 2: Run OG tests to verify failure**

Run: `pnpm exec vitest run scripts/og-layout.test.ts`

Expected: FAIL because `latest` is not accepted and `api/og.tsx` reads only `public/data.json`.

- [ ] **Step 3: Update `api/og.tsx` data imports**

Replace the raw data import and version import block with:

```ts
import latestData from '../public/data.json';
import data49 from '../public/data/v49.json';
import data50 from '../public/data/v50.json';
import data51 from '../public/data/v51.json';
import { characterImageFor, displayRealmLabel } from '../shared/character';
import {
  LEGACY_SHARE_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '../shared/version';
```

Add the data map near constants:

```ts
const characterDataByVersion = {
  latest: latestData,
  v49: data49,
  v50: data50,
  v51: data51,
} as const satisfies Record<VersionKey, CharacterData>;
```

- [ ] **Step 4: Resolve versions inside OG handler**

Replace the current `imageVersion` and single `rawData` lookup with:

```ts
const directVersion = normalizeVersionKey(getQueryParam(request, 'version'));
const version = sharePayload
  ? (sharePayload.version ?? LEGACY_SHARE_VERSION_KEY)
  : (directVersion ?? 'latest');
const rev = fragment ? 2 : (sharePayload?.rev ?? normalizeShareRev(getQueryParam(request, 'rev')) ?? DEFAULT_SHARE_REV);

if (!name) {
  return new Response('Name is required', { status: 400 });
}

const data = characterDataByVersion[version] as CharacterData;
const character = data.characters.find(
  (c: CharacterRecord) => c.name === name || c.aliases.includes(name)
);
```

Use:

```ts
const imageUrl = characterImageFor(character, version);
```

- [ ] **Step 5: Update module format test for shared version compilation**

In `scripts/api-module-format.test.ts`, after compiled shared reads, add:

```ts
const compiledSharedVersion = readFileSync(join(outputDir, 'shared/version.js'), 'utf8');
expect(compiledShare).toContain('require("../shared/version")');
expect(compiledOg).toContain('require("../shared/version")');
expect(compiledSharedVersion).toContain('function normalizeVersionKey');
```

- [ ] **Step 6: Run OG and module format tests**

Run: `pnpm exec vitest run scripts/og-layout.test.ts scripts/api-module-format.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add api/og.tsx scripts/og-layout.test.ts scripts/api-module-format.test.ts
git commit -m "feat(og): render shares by version"
```

## Task 8: Full Verification and Cleanup

**Files:**
- Review: `shared/version.ts`
- Review: `shared/character.ts`
- Review: `scripts/data-cleaner.ts`
- Review: `scripts/build-data.ts`
- Review: `src/App.tsx`
- Review: `api/share.ts`
- Review: `api/og.tsx`
- Review: generated `public/data*.json`

- [ ] **Step 1: Search for stale version names and old helpers**

Run:

```bash
rg -n "ImageVersion|imageVersion|onImageVersion|normalizeImageVersion|IMAGE_VERSIONS|DEFAULT_IMAGE_VERSION|SUPPORTED_SOURCE_VERSIONS|SourceVersion" src shared api scripts
```

Expected: no matches except in old commit history unavailable to `rg`. If matches remain, rename them to `VersionKey`, `version`, `onVersionChange`, or shared helper names before proceeding.

- [ ] **Step 2: Run generated data build**

Run: `pnpm build:data`

Expected: writes `public/data/v49.json`, `public/data/v50.json`, `public/data/v51.json`, and `public/data.json` with no thrown errors.

- [ ] **Step 3: Run targeted test suite**

Run:

```bash
pnpm exec vitest run shared/version.test.ts shared/character.test.ts scripts/data-cleaner.test.ts scripts/build-data.test.ts scripts/build-data.integration.test.ts src/data/loadCharacterData.test.ts src/components/ShareButton.test.tsx src/App.test.tsx scripts/share-shortlink.test.ts scripts/og-layout.test.ts scripts/api-module-format.test.ts
```

Expected: PASS.

- [ ] **Step 4: Run full test suite**

Run: `pnpm test`

Expected: PASS.

- [ ] **Step 5: Run production build**

Run: `pnpm build`

Expected: PASS, including `pnpm build:data`, `tsc -b`, and `vite build`.

- [ ] **Step 6: Inspect generated data invariants**

Run:

```bash
node - <<'NODE'
const fs = require('fs');
const checks = [
  ['public/data/v49.json', 'v49', 'v49'],
  ['public/data/v50.json', 'v50', 'v50'],
  ['public/data/v51.json', 'v51', 'v51'],
  ['public/data.json', 'latest', 'v51'],
];
for (const [file, sourceVersion, imageVersion] of checks) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const missing = data.characters.filter((item) => !item.images[imageVersion]).map((item) => item.name);
  const nonCharacter = data.characters.filter((item) => /地点|势力|物品|灵宠|秘境/.test(item.sourceComment)).map((item) => item.name);
  console.log(file, {
    sourceVersion: data.sourceVersion,
    characters: data.characters.length,
    missingCurrentImages: missing.length,
    nonCharacter: nonCharacter.length,
  });
  if (data.sourceVersion !== sourceVersion) process.exitCode = 1;
  if (nonCharacter.length > 0) process.exitCode = 1;
}
NODE
```

Expected: each `sourceVersion` matches the file role, and `nonCharacter` is `0`.

- [ ] **Step 7: Check git diff**

Run: `git diff --check`

Expected: no whitespace errors.

- [ ] **Step 8: Commit final generated-data or cleanup changes**

If previous tasks left regenerated files or cleanup edits unstaged, commit them:

```bash
git add public/data.json public/data/v49.json public/data/v50.json public/data/v51.json
git commit -m "chore(data): refresh versioned data"
```

Skip this commit if there are no staged changes after verification.
