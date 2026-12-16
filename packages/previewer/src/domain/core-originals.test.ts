import { emptyTavernSnapshot, tavernRegex } from '../../testing/tavern-snapshot';
import { describe, expect, it } from 'vitest';

import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernRegexObservableV1,
} from '@daoyuan/domain/tavern';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexObservableV2,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import {
  createLocalPreviewCoreReplacementSource,
  localPreviewCoreObservedContentMatches,
} from './core-originals';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';
import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

const REGISTERED_ID = 'daoyuan.regex.status_bar';
const CAPTURED_ID = 'daoyuan.regex.capture_only';
const LORE_ID = 'daoyuan.worldbook.core_lore';
const HASH = `sha256:${'a'.repeat(64)}`;

const registered = tavernRegex({
  id: '01890d57-02d8-4cc1-98a1-000000000001',
  scriptName: 'Status bar',
  findRegex: '<status>',
  replaceString: '<div>$1</div>',
  enabled: false,
  trimStrings: ['  '],
  source: { userInput: false, aiOutput: true, slashCommand: true, worldInfo: false, reasoning: true },
  destination: { display: true, prompt: false },
  minDepth: 1,
  maxDepth: 4,
});

const captured = tavernRegex({
  id: '01890d57-02d8-4cc1-98a1-000000000002',
  scriptName: 'Capture only',
  findRegex: 'CAPTURED',
  replaceString: 'captured body',
});

const definitions: readonly CardBuiltinEntry[] = [{
  entryId: REGISTERED_ID,
  kind: 'regex',
  defaultEnabled: false,
  sourceBinding: {
    sourceType: 'regex', sourceId: registered.id, sourceName: registered.scriptName, contentHash: HASH,
  },
  tavernRegex: registered,
}, {
  entryId: CAPTURED_ID,
  kind: 'regex',
  defaultEnabled: true,
  sourceBinding: {
    sourceType: 'regex', sourceId: captured.id, sourceName: captured.scriptName, contentHash: HASH,
  },
}, {
  entryId: LORE_ID,
  kind: 'worldbook',
  defaultEnabled: true,
  sourceBinding: { sourceType: 'worldbook', sourceId: 7, sourceName: 'Core Lore', contentHash: HASH },
}] as unknown as readonly CardBuiltinEntry[];

function loreEntry(name = 'Core Lore', content = 'Published lore') {
  return {
    uid: 7,
    name,
    enabled: false,
    strategy: {
      type: 'selective' as const,
      keys: ['lore'],
      keysSecondary: { logic: 'and_any' as const, keys: [] },
      scanDepth: 4,
    },
    position: { type: 'after_character_definition' as const, role: 'system' as const, depth: 0, order: 100 },
    content,
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
    effect: { sticky: null, cooldown: null, delay: null },
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: false,
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  };
}

function snapshot(regexes = [registered, captured], lore = loreEntry()) {
  return createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_core_originals',
    cardName: 'Fixture card',
    worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: lore }],
    regexes: regexes.map((regex, index) => ({ sourceId: `regex_source_${index}`, managed: null, regex })),
  });
}

function binding(
  capturedStatus: 'exact' | 'modified' = 'exact',
  loreStatus: 'exact' | 'modified' = 'exact',
): LocalCardManifestBindingV1 {
  return {
    status: 'exact',
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    coreVersion: '5.2.0',
    cardManifestHash: HASH,
    matchedNameKind: 'formal',
    manifest: {
      coreVersion: '5.2.0',
      source: { catalogVersion: 'v52', formalName: 'Fixture card', aliases: [], contentHash: HASH },
      entries: definitions,
      entryGroups: [],
    },
    entries: [
      { entryId: CAPTURED_ID, kind: 'regex', status: capturedStatus, sourceIndex: 1, enabled: true, diagnostics: [] },
      { entryId: REGISTERED_ID, kind: 'regex', status: 'exact', sourceIndex: 0, enabled: false, diagnostics: [] },
      { entryId: LORE_ID, kind: 'worldbook', status: loreStatus, sourceIndex: 0, enabled: false, diagnostics: [] },
    ],
    diagnostics: [],
  } as unknown as LocalCardManifestBindingV1;
}

describe('local preview core replacement originals', () => {
  it('reads a Regex original from the registered card source, reproducing its published observable', () => {
    const source = createLocalPreviewCoreReplacementSource(binding(), snapshot())!;
    const original = source.original(REGISTERED_ID);

    expect(source.version).toBe('5.2.0');
    expect(source.entries.map(({ entryId }) => entryId)).toEqual([REGISTERED_ID, CAPTURED_ID, LORE_ID]);
    expect(original).toEqual({
      id: registered.id,
      scriptName: 'Status bar',
      disabled: true,
      runOnEdit: false,
      findRegex: '<status>',
      trimStrings: ['  '],
      replaceString: '<div>$1</div>',
      placement: [2, 3, 6],
      substituteRegex: 0,
      minDepth: 1,
      maxDepth: 4,
      markdownOnly: true,
      promptOnly: false,
    });
    // The Tavern host restores the same original with the same Rules inverse.
    expect(original).toEqual(projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: registered }));
    // The published hash is over this observable: the inverse loses nothing it covers.
    expect(projectWorkshopTavernObservableV2ToV1(projectWorkshopDymodRegexObservableV2(original)))
      .toEqual(projectWorkshopTavernRegexObservableV1(registered));
    // A local edit never changes the published original.
    const edited = createLocalPreviewCoreReplacementSource(
      binding(),
      snapshot([{ ...registered, replaceString: 'edited' }, captured]),
    )!;
    expect(edited.original(REGISTERED_ID)).toEqual(original);
  });

  it('reads an unregistered Regex from its capture only while that still equals the published hash', () => {
    const exact = createLocalPreviewCoreReplacementSource(binding('exact'), snapshot())!.original(CAPTURED_ID);
    expect(exact).toMatchObject({
      id: captured.id,
      scriptName: 'Capture only',
      disabled: false,
      findRegex: 'CAPTURED',
      replaceString: 'captured body',
    });
    expect(createLocalPreviewCoreReplacementSource(binding('modified'), snapshot())!.original(CAPTURED_ID))
      .toBeNull();
  });

  it('restores a Worldbook original from its exact capture under its registered UID and name', () => {
    const local = snapshot();
    const original = createLocalPreviewCoreReplacementSource(binding(), local)!.original(LORE_ID);
    const observable = local.projection.worldbooks[0]!.contentIdentity;

    // The identity is the registered name with the author default, never the live switch.
    expect(original).toMatchObject({
      displayName: 'Core Lore',
      images: [],
      worldbook: { comment: 'Core Lore', enabled: true, content: 'Published lore' },
    });
    expect(observable.kind).toBe('tavern-observable');
    expect(projectWorkshopDymodWorldbookObservableV2((original as { worldbook: unknown }).worldbook))
      .toEqual(observable.kind === 'tavern-observable' ? observable.value : null);
    expect(localPreviewCoreObservedContentMatches(definitions[2]!, local, 0, original!)).toBe(true);
    expect(localPreviewCoreObservedContentMatches(
      definitions[2]!,
      snapshot(undefined, loreEntry('Core Lore', 'Edited lore')),
      0,
      original!,
    )).toBe(false);
  });

  it('reads a built-in whose capture is modified, renamed or absent, and unknown entries, as unavailable', () => {
    expect(createLocalPreviewCoreReplacementSource(binding('exact', 'modified'), snapshot())!.original(LORE_ID))
      .toBeNull();
    // The Tavern host finds a built-in record only under its registered name.
    expect(createLocalPreviewCoreReplacementSource(binding(), snapshot(undefined, loreEntry('Renamed')))!
      .original(LORE_ID)).toBeNull();
    expect(createLocalPreviewCoreReplacementSource(binding(), snapshot())!.original('daoyuan.regex.unknown'))
      .toBeNull();
  });

  it('reads every built-in original through one injectable originals port', () => {
    const seen: string[] = [];
    const source = createLocalPreviewCoreReplacementSource(binding(), snapshot(), ({ entry, exactCapture }) => {
      seen.push(`${entry.entryId}:${exactCapture === null ? 'none' : String(exactCapture.sourceId)}`);
      return entry.entryId === LORE_ID ? { displayName: 'From originals document' } : null;
    })!;

    expect(source.original(LORE_ID)).toEqual({ displayName: 'From originals document' });
    expect(source.original(REGISTERED_ID)).toBeNull();
    // Each original is read once per source.
    expect(source.original(LORE_ID)).toEqual({ displayName: 'From originals document' });
    expect(seen).toEqual([`${LORE_ID}:7`, `${REGISTERED_ID}:${registered.id}`]);
  });

  it('has no core source for an unsupported card', () => {
    expect(createLocalPreviewCoreReplacementSource({
      ...binding(),
      status: 'unsupported-card',
      coreVersion: null,
      cardManifestHash: null,
      matchedNameKind: null,
      manifest: null,
      entries: [],
    } as unknown as LocalCardManifestBindingV1, snapshot())).toBeNull();
  });

  it('compares captured controlled content with expected content, never the switch', () => {
    const local = snapshot();
    const expected = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: registered }) as never;
    const definition = definitions[0]!;

    expect(localPreviewCoreObservedContentMatches(definition, local, 0, expected)).toBe(true);
    expect(localPreviewCoreObservedContentMatches(definition, local, 0, {
      ...(expected as Record<string, unknown>), disabled: false,
    } as never)).toBe(true);
    expect(localPreviewCoreObservedContentMatches(definition, local, 0, {
      ...(expected as Record<string, unknown>), replaceString: 'other',
    } as never)).toBe(false);
    // Content that projects to no Worldbook behavior never matches a capture.
    expect(localPreviewCoreObservedContentMatches(definitions[2]!, local, 0, {})).toBe(false);
  });
});
