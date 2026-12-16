import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import {
  UnsupportedCardCoreVersionError,
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopPatchedEntryContentSchemaAt,
} from '@daoyuan/domain/entry-content';
import { workshopTavernObservableHashPayloadV1 } from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import {
  projectWorkshopDymodRegexObservableV1,
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookObservableV1,
} from '@daoyuan/rules/tavern-projection';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  createRegisteredCardSourceOriginalsReader,
  deriveRegisteredCardSourceOriginals,
  type RegisteredCardSourceOriginal,
  type RegisteredCardSourceOriginals,
} from './index';

const CHARACTER_POOL_CORE_VERSIONS: readonly string[] = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions;

type RawCardSource = {
  data: {
    character_book: { entries: { id: number }[] };
    extensions: { regex_scripts: { id: string; replaceString: string }[] };
  };
};

/** The registered card source exactly as `@daoyuan/data` holds it. */
function readRegisteredCardSource(coreVersion: string): RawCardSource {
  return JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as RawCardSource;
}

/** The binding hash of observable behavior, recomputed from the published Tavern projection. */
function tavernObservableHash(
  project: typeof projectWorkshopDymodRegexObservableV1 | typeof projectWorkshopDymodWorldbookObservableV1,
  body: unknown,
): string {
  const canonical = canonicalizeJson(workshopTavernObservableHashPayloadV1(project(body)));
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
}

const derived = new Map<CardManifestCoreVersion, Promise<Readonly<{
  core: PublishedCardCoreSnapshot;
  originals: RegisteredCardSourceOriginals;
}>>>();
function deriveRegistered(coreVersion: CardManifestCoreVersion) {
  if (!derived.has(coreVersion)) {
    derived.set(coreVersion, loadPublishedCardCoreSnapshot(coreVersion).then((core) => ({
      core,
      originals: deriveRegisteredCardSourceOriginals(core, readRegisteredCardSource(coreVersion)),
    })));
  }
  return derived.get(coreVersion)!;
}

function available(original: RegisteredCardSourceOriginal | undefined) {
  if (original?.status !== 'available') throw new Error(`Expected an available original, got ${JSON.stringify(original)}`);
  return original.content as Record<string, unknown>;
}

function regexEntry(core: PublishedCardCoreSnapshot, entryId: string) {
  const entry = core.card.entries.find((candidate) => candidate.entryId === entryId);
  if (entry?.sourceBinding.sourceType !== 'regex') throw new Error(`Missing built-in Regex ${entryId}`);
  return entry as Extract<CardBuiltinEntry, Readonly<{ kind: 'regex' }>>;
}

/** What each source type's original states about its binding, beyond its observable behavior. */
function expectBoundIdentity(entry: CardBuiltinEntry, content: Record<string, unknown>) {
  const { sourceBinding: binding } = entry;
  if (binding.sourceType === 'worldbook') {
    expect(content).toMatchObject({
      displayName: binding.sourceName,
      worldbook: { id: binding.sourceId, comment: binding.sourceName, enabled: entry.defaultEnabled },
      images: [],
    });
    expect(tavernObservableHash(projectWorkshopDymodWorldbookObservableV1, content.worldbook))
      .toBe(binding.tavernObservableHash);
  } else if (binding.sourceType === 'regex') {
    expect(content).toMatchObject({
      id: binding.sourceId,
      scriptName: binding.sourceName,
      disabled: !entry.defaultEnabled,
    });
    expect(tavernObservableHash(projectWorkshopDymodRegexObservableV1, content)).toBe(binding.tavernObservableHash);
  } else {
    expect(content).toMatchObject({ name: binding.sourceName, enabled: entry.defaultEnabled });
  }
}

// Divider names with surrounding whitespace cannot be entity display names.
function expectedUnrepresentable(entry: CardBuiltinEntry): boolean {
  return entry.sourceBinding.sourceType === 'worldbook'
    && !workshopDymodEntityDisplayNameSchemaV1.safeParse(entry.sourceBinding.sourceName).success;
}

describe.each(CARD_MANIFEST_CORE_VERSIONS)('registered card source originals of core %s', (coreVersion) => {
  it('derives a verified original of every built-in entry, or names why it cannot', async () => {
    const { core, originals } = await deriveRegistered(coreVersion);

    expect(originals.coreVersion).toBe(coreVersion);
    expect(originals.cardManifestHash).toBe(core.cardManifestHash);
    expect(Object.keys(originals.originals)).toEqual(core.card.entries.map(({ entryId }) => entryId));
    const contentSchemaOf = (kind: CardBuiltinEntry['kind']) => (
      workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, kind, 'published')
    );
    let availableCount = 0;
    for (const entry of core.card.entries) {
      const original = originals.original(entry.entryId);
      expect(original).toMatchObject({ entryId: entry.entryId, kind: entry.kind });
      if (original?.status === 'available') {
        availableCount += 1;
        expect(contentSchemaOf(entry.kind).parse(original.content)).toEqual(original.content);
        expectBoundIdentity(entry, available(original));
      } else {
        expect(original).toMatchObject({ status: 'unavailable', reason: 'unrepresentable' });
        expect(expectedUnrepresentable(entry)).toBe(true);
      }
    }
    expect(availableCount).toBeGreaterThan(core.card.entries.length * 0.9);
    expect(originals.original('daoyuan.worldbook.not_a_builtin_entry')).toBeUndefined();
  });

  it('restores the tavernRegex the manifest states for a Regex', async () => {
    const { core, originals } = await deriveRegistered(coreVersion);
    const stated = core.card.entries.flatMap((entry) => (
      entry.kind === 'regex' && entry.tavernRegex !== undefined ? [entry] : []
    ));

    expect(stated.map(({ entryId }) => entryId)).toEqual(
      CHARACTER_POOL_CORE_VERSIONS.includes(coreVersion)
        ? WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ sourceEntryId }) => sourceEntryId)
        : [],
    );
    for (const entry of stated) {
      const content = available(originals.original(entry.entryId));
      expect(projectWorkshopDymodRegexToTavernV1(
        content as Parameters<typeof projectWorkshopDymodRegexToTavernV1>[0],
        entry.sourceBinding.sourceName,
        entry.sourceBinding.sourceId,
        entry.defaultEnabled,
      )).toEqual(entry.tavernRegex);
    }
  });
});

describe('an original that cannot be verified', () => {
  const coreVersion = '5.6.0';
  const poolEntryId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId;
  const worldbookEntryId = 'daoyuan.worldbook.玄天界介绍';

  /** A mutable copy of the exact card and its source. */
  async function registered() {
    const { core } = await deriveRegistered(coreVersion);
    return { core: structuredClone(core), source: readRegisteredCardSource(coreVersion) };
  }

  function sourceRegex(source: RawCardSource, sourceId: string) {
    const record = source.data.extensions.regex_scripts.find(({ id }) => id === sourceId);
    if (!record) throw new Error(`Missing source Regex ${sourceId}`);
    return record;
  }

  it('is unavailable when its bound record changed or is gone', async () => {
    const { core, source } = await registered();
    const entry = regexEntry(core, poolEntryId);
    sourceRegex(source, entry.sourceBinding.sourceId).replaceString = 'edited';
    const worldbook = core.card.entries.find(({ entryId }) => entryId === worldbookEntryId)!;
    source.data.character_book.entries = source.data.character_book.entries
      .filter(({ id }) => id !== worldbook.sourceBinding.sourceId);

    const originals = deriveRegisteredCardSourceOriginals(core, source);
    expect(originals.original(poolEntryId)).toEqual({
      status: 'unavailable', entryId: poolEntryId, kind: 'regex', reason: 'source-binding-mismatch',
    });
    expect(originals.original(worldbookEntryId)).toMatchObject({ status: 'unavailable', reason: 'source-entry-missing' });
  });

  it('is unavailable when the manifest states another or no observable behavior', async () => {
    const { core, source } = await registered();
    const worldbook = core.card.entries.find(({ entryId }) => entryId === worldbookEntryId)!;
    (worldbook.sourceBinding as { tavernObservableHash?: string }).tavernObservableHash = `sha256:${'0'.repeat(64)}`;
    const regex = regexEntry(core, poolEntryId);
    delete (regex.sourceBinding as { tavernObservableHash?: string }).tavernObservableHash;

    const originals = deriveRegisteredCardSourceOriginals(core, source);
    expect(originals.original(worldbookEntryId)).toMatchObject({ status: 'unavailable', reason: 'observable-mismatch' });
    expect(originals.original(poolEntryId)).toMatchObject({ status: 'unavailable', reason: 'observable-mismatch' });
  });

  it('is unavailable when the manifest tavernRegex disagrees with the source', async () => {
    const { core, source } = await registered();
    const regex = regexEntry(core, poolEntryId);
    (regex.tavernRegex as { replaceString: string }).replaceString = 'another body';

    expect(deriveRegisteredCardSourceOriginals(core, source).original(poolEntryId))
      .toMatchObject({ status: 'unavailable', reason: 'manifest-regex-mismatch' });
  });

  it('makes every original unavailable when the source is not a card source', async () => {
    const { core } = await deriveRegistered(coreVersion);
    const originals = deriveRegisteredCardSourceOriginals(core, { data: null });

    expect(Object.values(originals.originals).every((original) => (
      original.status === 'unavailable' && original.reason === 'source-unavailable'
    ))).toBe(true);
  });
});

describe('the registered card source originals reader', () => {
  it('reads each exact published core once and keeps its verified originals', async () => {
    const readSource = vi.fn(async (coreVersion: string) => readRegisteredCardSource(coreVersion));
    const reader = createRegisteredCardSourceOriginalsReader({ readSource });

    const first = await reader.load('5.5.7');
    expect(first.coreVersion).toBe('5.5.7');
    expect(first.cardManifestHash).toBe((await loadPublishedCardCoreSnapshot('5.5.7')).cardManifestHash);
    expect(available(first.original(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId)))
      .toMatchObject({ scriptName: expect.any(String) });
    await expect(reader.load('5.5.7')).resolves.toBe(first);
    expect(readSource).toHaveBeenCalledTimes(1);
  });

  it('reports a source it cannot read as unavailable and reads it again next time', async () => {
    const readSource = vi.fn()
      .mockRejectedValueOnce(new Error('source storage is unavailable'))
      .mockImplementation(async (coreVersion: string) => readRegisteredCardSource(coreVersion));
    const reader = createRegisteredCardSourceOriginalsReader({ readSource });

    const unread = await reader.load('5.6.0');
    expect(Object.values(unread.originals).every((original) => (
      original.status === 'unavailable' && original.reason === 'source-unavailable'
    ))).toBe(true);
    const read = await reader.load('5.6.0');
    expect(read.original('daoyuan.worldbook.玄天界介绍')?.status).toBe('available');
    expect(readSource).toHaveBeenCalledTimes(2);
  });

  it('rejects a core version that is not published', async () => {
    const readSource = vi.fn(async () => ({}));
    const reader = createRegisteredCardSourceOriginalsReader({ readSource });

    await expect(reader.load('5.6')).rejects.toBeInstanceOf(UnsupportedCardCoreVersionError);
    expect(readSource).not.toHaveBeenCalled();
  });
});
