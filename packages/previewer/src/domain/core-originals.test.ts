import { registeredCardScript } from '../../testing/card';
import { createLocalSnapshotFromWorkshopTavern, currentTavernSnapshot, emptyTavernSnapshot, loreEntry, tavernRegex } from '../../testing/tavern-snapshot';
import { describe, expect, it } from 'vitest';

import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { injectionId } from '@daoyuan/content/workshop-identity';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernRegexObservableV1,
  type WorkshopTavernObservedWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexObservableV2,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import {
  createLocalPreviewCoreReplacementSource,
  compareLocalPreviewCoreContent,
  historicalInjectionCandidates,
} from './core-originals';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';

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

function snapshot(
  regexes = [registered, captured],
  lore: WorkshopTavernObservedWorldbookEntryV2 = loreEntry(),
) {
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
    expect([...source.definitions.keys()]).toEqual([REGISTERED_ID, CAPTURED_ID, LORE_ID]);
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

  it.each(['Core Lore', 'Core Lore\nLocal annotation'])('restores the published title from %j', name => {
    const local = snapshot(undefined, loreEntry(name));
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
    expect(compareLocalPreviewCoreContent(definitions[2]!, local, 0, original!)).toBe('exact');
    expect(compareLocalPreviewCoreContent(
      definitions[2]!,
      snapshot(undefined, loreEntry('Core Lore', 'Edited lore')),
      0,
      original!,
    )).toBe('modified');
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

  it('prefers verified originals and falls back to exact captures for other entries', () => {
    const verified = new Map([[LORE_ID, { displayName: 'From originals document' }]]);
    const source = createLocalPreviewCoreReplacementSource(binding(), snapshot(), verified)!;
    expect(source.original(LORE_ID)).toEqual({ displayName: 'From originals document' });
    expect(source.original(REGISTERED_ID)).toMatchObject({ id: registered.id });
  });

  it('offers a restore only for an edited record that still identifies its entry', () => {
    const modified = (lore: ReturnType<typeof loreEntry>, verified?: ReadonlyMap<string, WorkshopEntryPatchJson>) => (
      createLocalPreviewCoreReplacementSource(binding('exact', 'modified'), snapshot(undefined, lore), verified)!.modifiedEntries()
    );
    const published = new Map([[LORE_ID, createLocalPreviewCoreReplacementSource(binding(), snapshot())!.original(LORE_ID)!]]);

    expect(createLocalPreviewCoreReplacementSource(binding(), snapshot())!.modifiedEntries()).toEqual([]);
    // An original nothing has read yet can still be read when the restore asks for it.
    expect(modified(loreEntry('Core Lore', 'My lore'))).toEqual([LORE_ID]);
    expect(modified(loreEntry('Core Lore', 'My lore'), published)).toEqual([LORE_ID]);
    expect(modified(loreEntry('Core Lore'), published)).toEqual([]);
    expect(modified(loreEntry('Renamed', 'My lore'), published)).toEqual([]);
  });

  it('names each controlled field a restore changes, never the switch', () => {
    const lore = loreEntry('Core Lore', 'My lore');
    const source = createLocalPreviewCoreReplacementSource(binding('modified', 'modified'), snapshot(
      [registered, { ...captured, enabled: !captured.enabled, maxDepth: 9 }],
      { ...lore, enabled: !lore.enabled, probability: 40 },
    ))!;
    const published = createLocalPreviewCoreReplacementSource(binding(), snapshot())!;

    expect(source.changes(LORE_ID, published.original(LORE_ID)!)).toEqual([
      { fieldId: 'worldbook.content', before: 'My lore', after: 'Published lore' },
      {
        fieldId: 'worldbook.extensions',
        before: expect.stringContaining('"probability": 40'),
        after: expect.stringContaining('"probability": 100'),
      },
    ]);
    expect(source.changes(CAPTURED_ID, published.original(CAPTURED_ID)!)).toEqual([
      { fieldId: 'regex.maxDepth', before: '9', after: 'null' },
    ]);
    expect(source.changes('daoyuan.regex.unknown', {})).toBeNull();
  });

  it('shows inherited group scoring that a restore turns off beside a body edit', () => {
    const lore = { ...loreEntry('Core Lore', 'My lore'), useGroupScoring: 'same_as_global' as const };
    const source = createLocalPreviewCoreReplacementSource(binding('exact', 'modified'), snapshot(undefined, lore))!;
    const original = createLocalPreviewCoreReplacementSource(binding(), snapshot())!.original(LORE_ID)!;

    expect(source.changes(LORE_ID, original)).toEqual([
      { fieldId: 'worldbook.content', before: 'My lore', after: 'Published lore' },
      {
        fieldId: 'worldbook.extensions',
        before: expect.stringContaining('"use_group_scoring": "same_as_global"'),
        after: expect.stringContaining('"use_group_scoring": false'),
      },
    ]);
  });

  it('has no core source for an unsupported card', () => {
    expect(createLocalPreviewCoreReplacementSource({
      ...binding(),
      status: 'unsupported-card',
      coreVersion: null,
      cardManifestHash: null,
      manifest: null,
      entries: [],
    } as unknown as LocalCardManifestBindingV1, snapshot())).toBeNull();
  });

  it('compares captured controlled content with expected content, never the switch', () => {
    const local = snapshot();
    const expected = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: registered });
    const definition = definitions[0]!;

    expect(compareLocalPreviewCoreContent(definition, local, 0, expected)).toBe('exact');
    expect(compareLocalPreviewCoreContent(definition, local, 0, {
      ...expected, disabled: false,
    })).toBe('exact');
    expect(compareLocalPreviewCoreContent(definition, local, 0, {
      ...expected, replaceString: 'other',
    })).toBe('modified');
    // Content that projects to no Worldbook behavior proves neither a match nor a local edit.
    expect(compareLocalPreviewCoreContent(definitions[2]!, local, 0, {})).toBeNull();
  });
});

describe('historical character-pool injection effects', () => {
  const coreVersion = '5.5.7';
  const SLOT_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0]!.sourceEntryId;
  const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0]!.slot;
  const original = tavernRegex({
    id: '01890d57-02d8-4cc1-98a1-000000000010',
    scriptName: 'Pool slot',
    findRegex: `[${slot}]`,
    replaceString: 'Card pool',
  });
  const current = workshopCharacterPoolReplaceString(coreVersion, 0);
  const [superseded] = workshopCharacterPoolSupersededReplaceStrings(coreVersion, 0);
  const reviewedFind = workshopCharacterPoolFindRegex(slot);

  function poolBinding(embedded = true): LocalCardManifestBindingV1 {
    const entry = {
      entryId: SLOT_ID,
      kind: 'regex',
      defaultEnabled: true,
      sourceBinding: { sourceType: 'regex', sourceId: original.id, sourceName: original.scriptName, contentHash: HASH },
      ...(embedded && { tavernRegex: original }),
    };
    return {
      ...binding(),
      coreVersion,
      manifest: { ...binding().manifest, coreVersion, entries: [entry] },
      entries: [{ entryId: SLOT_ID, kind: 'regex', status: 'modified', sourceIndex: 0, enabled: true, diagnostics: [] }],
    } as unknown as LocalCardManifestBindingV1;
  }

  function captured(fields: Partial<typeof original>, installation: Record<string, unknown> | null = null) {
    return createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_pool_slot',
      cardName: 'Fixture card',
      installation,
      regexes: [{ sourceId: 'regex_source_0', managed: null, regex: { ...original, ...fields } }],
    } as never);
  }

  function ledger(fields: Record<string, unknown>) {
    return {
      installationId: '01890d57-02d8-4cc1-98a1-123456789777',
      revision: 2,
      registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
      planHash: '6'.repeat(64),
      packages: [],
      replacements: [],
      ...fields,
    };
  }

  it.each([
    ['the current template', { findRegex: reviewedFind, replaceString: current }],
    ['a superseded template', { findRegex: reviewedFind, replaceString: superseded! }],
    ['a superseded template under the card\'s own find', { replaceString: superseded! }],
  ])('reads %s no Ledger records as a historical injection effect', (_name, fields) => {
    const source = createLocalPreviewCoreReplacementSource(poolBinding(), captured(fields))!;
    expect(historicalInjectionCandidates(poolBinding(), captured(fields))).toEqual([SLOT_ID]);
    expect(source.historicalInjections()).toEqual([SLOT_ID]);
    expect(source.observe(SLOT_ID)).toBe('exact');
  });

  it('still reads a player edit of the slot as modified', () => {
    const source = createLocalPreviewCoreReplacementSource(poolBinding(), captured({ replaceString: 'My pool' }))!;
    expect(source.historicalInjections()).toEqual([]);
    expect(source.observe(SLOT_ID)).toBe('modified');
  });

  it('needs the card\'s original to recognize an effect', () => {
    const capture = captured({ findRegex: reviewedFind, replaceString: current });
    expect(createLocalPreviewCoreReplacementSource(poolBinding(false), capture)!.historicalInjections()).toEqual([]);
    const verified = new Map([[SLOT_ID, projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: original })]]);
    expect(createLocalPreviewCoreReplacementSource(poolBinding(false), capture, verified)!.historicalInjections())
      .toEqual([SLOT_ID]);
  });

  it.each([
    ['records built-in membership', ledger({ installedBuiltinDlcs: [], coreVersion })],
    ['records an external injection release', ledger({ packages: [{ packageId: injectionId, version: coreVersion }] })],
  ])('leaves the slot to the Ledger when it %s', (_name, installation) => {
    const fields = { findRegex: reviewedFind, replaceString: current };
    expect(historicalInjectionCandidates(poolBinding(), { ...captured(fields), tavern: { ...captured(fields).tavern!, installation } } as never))
      .toEqual([]);
  });

  it('accepts a reviewed template on recorded content only where injection declares it', () => {
    const source = createLocalPreviewCoreReplacementSource(poolBinding(), captured({ replaceString: superseded! }))!;
    const content = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: original });
    expect(source.observe(SLOT_ID, { content, ownerVersion: coreVersion, declarations: [{ packageId: injectionId }] }))
      .toBe('exact');
    expect(source.observe(SLOT_ID, { content, ownerVersion: coreVersion, declarations: [{ packageId: 'mod:other' }] }))
      .toBe('modified');
  });
});

describe('the button group the Phone enables at startup', () => {
  const PHONE_ID = 'daoyuan.script.phone';
  const open = { name: '開啟小手機', visible: true };
  const whale = { name: '鯨魚娘開關', visible: true };
  const startupButtons = [open, whale];
  const started = { button: { enabled: true, buttons: startupButtons } };

  /** One shipped script, and how a capture of its edited record compares. */
  async function shipped(coreVersion: string, entryId = PHONE_ID) {
    const { card } = await loadPublishedCardCoreSnapshot(coreVersion);
    const entry = card.entries.find(candidate => candidate.entryId === entryId)!;
    const script = await registeredCardScript(card.coreVersion, String(entry.sourceBinding.sourceId));
    const { id: _id, ...original } = script;
    const captured = (fields: Partial<WorkshopTavernObservedScriptV1>) => createLocalPreviewCoreReplacementSource({
      ...binding(), coreVersion,
      manifest: { ...binding().manifest, coreVersion, entries: [entry] },
      entries: [{ entryId, kind: 'script', status: 'modified', sourceIndex: 0, enabled: true, diagnostics: [] }],
    } as unknown as LocalCardManifestBindingV1, createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(), snapshotId: 'snapshot_phone', cardName: card.source.formalName,
      scripts: [{ sourceId: 'script_source_0', managed: null, script: { ...script, ...fields } }],
    }), new Map([[entryId, original]]))!;
    return { original, captured };
  }

  it.each([
    ...['5.5.0', '5.5.1', '5.5.2', '5.5.3', '5.5.4', '5.5.5', '5.5.6', '5.5.7'].map(version => [version, 'runtime-only'] as const),
    // This loader pins a Phone release without the startup change.
    ['5.4.0', 'modified'], ['5.4.2', 'modified'],
  ] as const)('reads the group enabled on the shipped %s Phone as %s', async (version, comparison) => {
    const source = (await shipped(version)).captured(started);
    expect(source.observe(PHONE_ID)).toBe(comparison);
    expect(source.modifiedEntries()).toEqual(comparison === 'modified' ? [PHONE_ID] : []);
  });

  it.each<[string, Partial<WorkshopTavernObservedScriptV1>]>([
    ['code', { ...started, content: 'void 0;' }],
    ['export options', { ...started, export_with: { data: false, button: true } }],
    ['group missing a startup button', { button: { enabled: true, buttons: [whale] } }],
    ['group with an added button', { button: { enabled: true, buttons: [...startupButtons, { name: 'Manual', visible: true }] } }],
    ['group with hidden startup buttons', {
      button: { enabled: true, buttons: startupButtons.map(button => ({ ...button, visible: false })) },
    }],
  ])('still reads a changed %s as an edit', async (_name, fields) => {
    expect((await shipped('5.5.4')).captured(fields).observe(PHONE_ID)).toBe('modified');
  });

  it('keeps the group toggle of another script an edit', async () => {
    const { original, captured } = await shipped('5.5.4', 'daoyuan.script.mvu');
    const button = { enabled: !original.button.enabled, buttons: startupButtons };
    expect(captured({ button }).observe('daoyuan.script.mvu')).toBe('modified');
  });

  it('explains the group over a recorded patch only while the Phone code is the original', async () => {
    const { original, captured } = await shipped('5.5.4');
    const observe = (patch: Partial<WorkshopTavernObservedScriptV1>, fields: Partial<WorkshopTavernObservedScriptV1>) => (
      captured({ ...patch, ...fields }).observe(PHONE_ID, {
        content: { ...original, ...patch }, ownerVersion: '5.5.4', declarations: [{ packageId: 'mod:other' }],
      })
    );
    const exported = { export_with: { data: false, button: true } };
    expect(observe(exported, started)).toBe('runtime-only');
    expect(observe({ content: 'void 0;' }, started)).toBe('modified');
    // Startup keeps a patch's own buttons, shows its own hidden one and appends the other.
    const patched = { button: { enabled: false, buttons: [{ ...whale, visible: false }, { name: 'Patch', visible: false }] } };
    expect(observe(patched, { button: { enabled: true, buttons: [whale, { name: 'Patch', visible: false }, open] } })).toBe('runtime-only');
    expect(observe(patched, started)).toBe('modified');
    // Startup never turns the group off.
    expect(observe(started, { button: { ...started.button, enabled: false } })).toBe('modified');
  });
});
