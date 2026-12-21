import { builtinDlcs, injectionId } from '@daoyuan/content/workshop-identity';
import { createLocalPreviewCoreReplacementSource } from '@daoyuan/previewer/domain/core-originals';
import { currentTavernSnapshot, emptyTavernSnapshot, loreEntry } from '../../testing/tavern-snapshot';
import { describe, expect, it } from 'vitest';

import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';

import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  analyzeLocalPreviewReplacements,
  localPreviewReplacementOriginal,
  compareLocalPreviewReplacements,
  EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  type LocalPreviewReplacementRelease,
  type LocalPreviewReplacementTarget,
} from '@daoyuan/previewer/domain/replacements';
import { createLocalSnapshotFromWorkshopTavern } from '@daoyuan/previewer/domain/tavern-local-snapshot';

import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';

import { workshopPreviewTextBaseRequests } from './runtime-release-documents';
import {
  bindInstalledReplacements,
  planWorkshopPreviewReplacements,
  refreshWorkshopPreviewReplacementView,
  workshopPreviewInstalledReplacements,
  workshopPreviewReplacementObservations,
  type WorkshopPreviewLedgerReplacement,
} from './runtime-replacements';

const LORE_ID = 'daoyuan.worldbook.core_lore';
const HASH = `sha256:${'a'.repeat(64)}`;
const FIX = 'dlc:daoyuan.lore_fix';
const PATCH_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459260';
const loreTarget = { packageId: 'daoyuan.core', entryId: LORE_ID } as const;

const definitions = [{
  entryId: LORE_ID,
  kind: 'worldbook',
  defaultEnabled: true,
  sourceBinding: { sourceType: 'worldbook', sourceId: 7, sourceName: 'Core Lore', contentHash: HASH },
}] as unknown as readonly CardBuiltinEntry[];

function snapshot(content: string) {
  return createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_document_originals',
    cardName: 'Fixture card',
    worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry('Core Lore', content) }],
  });
}

/** The exact card; the lore capture is `exact` while unmodified and `modified` once a patch changed it. */
function binding(loreStatus: 'exact' | 'modified'): LocalCardManifestBindingV1 {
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
    entries: [{ entryId: LORE_ID, kind: 'worldbook', status: loreStatus, sourceIndex: 0, enabled: false, diagnostics: [] }],
    diagnostics: [],
  } as unknown as LocalCardManifestBindingV1;
}

/** The published original, as the card originals document states it. */
const documentOriginal = createLocalPreviewCoreReplacementSource(binding('exact'), snapshot('Published lore'))!
  .original(LORE_ID)!;
const documentOriginals: ReadonlyMap<string, WorkshopEntryPatchJson> = new Map([[LORE_ID, documentOriginal]]);

function fix(version: string, operations: readonly unknown[]): LocalPreviewReplacementRelease {
  return {
    packageId: FIX,
    version,
    document: {
      contentVersion: 4,
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: {
        [PATCH_ID]: { type: 'worldbook', operation: 'replace', target: loreTarget, patch: operations },
      },
    } as unknown as ReleaseDocument,
  };
}

const ledger = (version: string, ownerVersion = '5.2.0'): readonly WorkshopPreviewLedgerReplacement[] => [{
  target: loreTarget,
  kind: 'worldbook',
  ownerVersion,
  declarations: [{ packageId: FIX, version, entryId: PATCH_ID }],
} as WorkshopPreviewLedgerReplacement];

const withContent = (content: string) => ({
  ...(documentOriginal as Record<string, unknown>),
  worldbook: { ...(documentOriginal as { worldbook: Record<string, unknown> }).worldbook, content },
});

describe('built-in originals from the card originals document', () => {
  it('keeps a patched built-in entry reconcilable and restorable', async () => {
    const patched = snapshot('Patched lore');
    // Without the document, the patched capture stands for no original.
    const captureOnly = createLocalPreviewCoreReplacementSource(binding('modified'), patched);
    expect(captureOnly?.original(LORE_ID)).toBeNull();
    expect(await planWorkshopPreviewReplacements({
      core: captureOnly, source: ledger('1.0.0'), releases: [], analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
    })).toEqual({ status: 'blocked', target: loreTarget });

    const core = createLocalPreviewCoreReplacementSource(binding('modified'), patched, documentOriginals);
    expect(core?.original(LORE_ID)).toBe(documentOriginal);

    // A provider upgrade recomputes from the published original.
    const upgraded = fix('2.0.0', [{ op: 'replace', path: '/worldbook/content', value: 'Patched lore v2' }]);
    const analysis = analyzeLocalPreviewReplacements({ core, releases: [upgraded] });
    expect(analysis.issues).toEqual([]);
    expect(analysis.targets).toEqual([expect.objectContaining({ status: 'merged', content: withContent('Patched lore v2') })]);
    const reconciled = await planWorkshopPreviewReplacements({
      core, source: ledger('1.0.0'), releases: [upgraded], analysis,
    });
    expect(reconciled).toMatchObject({ status: 'planned', replacements: [{ target: loreTarget }] });

    // The last patch goes: the plan restores the document's original, whose
    // expected-content hash is the one the Tavern host derives from the same document.
    const removal = await planWorkshopPreviewReplacements({ core, source: ledger('2.0.0'), releases: [], analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1 });
    expect(removal).toEqual({
      status: 'planned',
      replacements: [{
        target: loreTarget, kind: 'worldbook', declarations: [],
        contentSha256: await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: documentOriginal }),
      }],
    });
  });
});

it('does not block renamed-card package removal on retained built-in replacements', async () => {
  const captured = createLocalSnapshotFromWorkshopTavern({
    ...currentTavernSnapshot(),
    snapshotId: 'snapshot_renamed_builtin_removal',
    cardName: 'Renamed card',
    installation: {
      installationId: '01890d57-02d8-4cc1-98a1-123456789778',
      revision: 2,
      registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
      planHash: '6'.repeat(64),
      coreVersion: '5.6.0',
      installedBuiltinDlcs: [injectionId],
      packages: [{
        packageId: FIX,
        displayName: 'Lore fix',
        installationOwnership: 'manual',
        version: '1.0.0',
        artifactSha256: 'b'.repeat(64),
        releaseDocumentSha256: 'c'.repeat(64),
        entries: [],
      }],
      replacements: [{
        target: loreTarget,
        kind: 'worldbook',
        ownerVersion: '5.6.0',
        declarations: [{ packageId: injectionId, version: '5.6.0', entryId: LORE_ID }],
      }],
    },
  });
  const binding = {
    status: 'unsupported-card', coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1, coreVersion: null,
    cardManifestHash: null, matchedNameKind: null, manifest: null, entries: [], diagnostics: [],
  } as LocalCardManifestBindingV1;
  const view = await refreshWorkshopPreviewReplacementView({
    snapshot: captured,
    binding,
    evidenceClosure: { releases: [] } as unknown as HydratedReleaseDocumentClosureV1,
    proposal: null,
    packageContent: new Map(),
    packageIntents: new Map([[FIX, { operation: 'remove' }]]),
    replacements: { core: null, installed: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1, restores: new Set() },
  });

  expect(view.plan).toEqual({ status: 'planned', replacements: [] });
});

it('reuses signed results on restore and undo, but invalidates them when the selected version changes', async () => {
  const captured = snapshot('My edit');
  const card = binding('modified');
  const core = createLocalPreviewCoreReplacementSource(card, captured, documentOriginals);
  const releases = ['1.0.0', '2.0.0'].map(version =>
    fix(version, [{ op: 'replace', path: '/worldbook/content', value: version }]));
  const proposal = (version: string) => ({ packages: [{ id: FIX, version }] }) as unknown as
    NonNullable<Parameters<typeof refreshWorkshopPreviewReplacementView>[0]['proposal']>;
  const input = {
    snapshot: captured, binding: card, proposal: proposal('1.0.0'),
    evidenceClosure: { releases } as unknown as HydratedReleaseDocumentClosureV1,
    packageContent: new Map(), packageIntents: new Map(),
    replacements: { core, installed: analyzeLocalPreviewReplacements({ core, releases: [] }), restores: new Set<string>() },
  };
  const first = await refreshWorkshopPreviewReplacementView(input);
  const key = 'daoyuan.core\u0000' + LORE_ID;
  const previous = { ...input, proposalState: input.proposal, replacementView: first };
  const restored = await refreshWorkshopPreviewReplacementView({
    ...input, previous, replacements: { ...input.replacements, restores: new Set([key]) },
  });
  expect(restored.plan).toBe(first.plan);
  expect(restored.restores.has(key)).toBe(true);
  const undo = await refreshWorkshopPreviewReplacementView({ ...input, previous: { ...previous,
    replacements: { ...input.replacements, restores: restored.restores }, replacementView: restored,
  } });
  expect(undo.restores.size).toBe(0);
  const upgraded = await refreshWorkshopPreviewReplacementView({ ...input, previous, proposal: proposal('2.0.0') });
  expect(upgraded.plan).toMatchObject({ replacements: [{
    contentSha256: await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: withContent('2.0.0') }),
  }] });
});

function builtinLore() {
  const owner = builtinDlcs.find(dlc => dlc.memberEntryIds.some(id => id.startsWith('daoyuan.worldbook.')))!;
  const entryId = owner.memberEntryIds.find(id => id.startsWith('daoyuan.worldbook.'))!;
  const target = { packageId: owner.packageId, entryId };
  const core = {
    preinstalledDlcs: [owner], version: owner.version, definitions: new Map([[entryId, { kind: 'worldbook' as const }]]),
    original: (id: string) => id === entryId ? documentOriginal : null,
    history: new Map(),
  };
  return { core, target };
}

it('restores from the card when a provider and its built-in owner leave without any release evidence', async () => {
  const { core, target } = builtinLore();
  const input = {
    core: null,
    source: [{ ...ledger('1.0.0', core.version)[0]!, target }],
    releases: [], analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  };
  expect(await planWorkshopPreviewReplacements(input)).toEqual({ status: 'blocked', target });
  expect(await planWorkshopPreviewReplacements({ ...input, core })).toEqual({
    status: 'planned', replacements: [{
      target, kind: 'worldbook', declarations: [],
      contentSha256: await workshopReplacementContentSha256({ target, kind: 'worldbook', content: documentOriginal }),
    }],
  });
});

it('requires a selected built-in owner and refuses the same Manifest ID through core', () => {
  const { core, target: { packageId, entryId } } = builtinLore();
  const provider = fix('1.0.0', []);
  const analyze = (owner: string, installedBuiltinDlcs: string[]) => analyzeLocalPreviewReplacements({
    core, installedBuiltinDlcs,
    releases: [{ ...provider, document: {
      ...provider.document, dependencies: { [owner]: core.version },
      entries: { [PATCH_ID]: {
        type: 'worldbook', operation: 'replace', target: { packageId: owner, entryId },
        patch: [{ op: 'replace', path: '/worldbook/content', value: 'Patched' }],
      } },
    } as ReleaseDocument }],
  });
  expect(analyze(packageId, [packageId]).targets[0]?.content).toEqual(withContent('Patched'));
  expect(analyze(packageId, []).issues[0]).toMatchObject({ reason: 'owner-dependency-missing' });
  expect(analyze(loreTarget.packageId, [packageId]).issues[0]).toMatchObject({ reason: 'target-missing' });
});

it('uses the pinned Manifest owner when a partial card omits the preinstalled DLC', () => {
  const { core, target } = builtinLore();
  const partial = { core: { ...core, preinstalledDlcs: [] }, owners: new Map() };
  expect(localPreviewReplacementOriginal({ ...partial, target })).toBeNull();
  expect(localPreviewReplacementOriginal({
    ...partial, target: { ...target, packageId: 'daoyuan.core' },
  })).toEqual(documentOriginal);
});

it('skips restoration when an owner upgrade removes the patched addition', async () => {
  const ownerId = 'dlc:daoyuan.lore';
  const entryId = 'entry_019ac375-2a81-7c02-9019-7ed13a459252';
  const owner = fix('2.0.0', []);
  const source = [{ ...ledger('1.0.0')[0]!, target: { packageId: ownerId, entryId }, ownerVersion: '1.0.0' }];
  const release = { ...owner, packageId: ownerId, document: { ...owner.document, entries: {} } };
  expect(await planWorkshopPreviewReplacements({
    core: null, source, releases: [release], analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  })).toEqual({ status: 'planned', replacements: [] });
});

it('blocks removing the last core patch when the card is unavailable', async () => {
  expect(await planWorkshopPreviewReplacements({ core: null, source: ledger('1.0.0'), releases: [], analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1 }))
    .toMatchObject({ status: 'blocked', target: loreTarget });
});

describe('a card replaced while patches remain', () => {
  /** The card as 5.2.0, whose Ledger records the patch computed on the earlier core 5.1.0. */
  function replacedCard(missingOtherRelease = false) {
    const installed = fix('1.0.0', [{ op: 'replace', path: '/worldbook/content', value: 'Patched lore' }]);
    const captured = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_replaced_card',
      cardName: 'Fixture card',
      // The new card's record is its own unpatched original.
      worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry('Core Lore', 'Published lore') }],
      installation: {
        installationId: '01890d57-02d8-4cc1-98a1-123456789777',
        revision: 2,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
        planHash: '6'.repeat(64),
        packages: [{
          packageId: FIX,
          displayName: 'Lore fix',
          installationOwnership: 'manual',
          version: '1.0.0',
          artifactSha256: 'b'.repeat(64),
          releaseDocumentSha256: 'c'.repeat(64),
          entries: [],
        }, ...missingOtherRelease ? [{
          packageId: 'mod:withdrawn',
          displayName: 'Withdrawn',
          installationOwnership: 'manual',
          version: '1.0.0',
          artifactSha256: 'd'.repeat(64),
          releaseDocumentSha256: 'e'.repeat(64),
          entries: [],
        }] : []],
        replacements: [...ledger('1.0.0', '5.1.0')],
      },
    });
    const core = createLocalPreviewCoreReplacementSource(binding('exact'), captured, documentOriginals);
    const closure = { releases: [installed] } as unknown as HydratedReleaseDocumentClosureV1;
    return { installed, captured, core, closure };
  }

  it('keeps proven source patches when an unrelated installed release is unavailable', () => {
    const { captured, core, closure } = replacedCard(true);
    const installed = workshopPreviewInstalledReplacements({ snapshot: captured, core, closure });
    expect(installed?.targets).toMatchObject([{ target: loreTarget, status: 'merged', content: withContent('Patched lore') }]);
  });

  it('does not use a yanked removal document as an installed patch provider', () => {
    const { captured, core, closure } = replacedCard();
    const installed = workshopPreviewInstalledReplacements({
      snapshot: captured, core,
      closure: { ...closure, releases: closure.releases.map(item => ({ ...item, availability: 'yanked' })) },
    });
    expect(installed?.targets).toMatchObject([{ target: loreTarget, status: 'original-unavailable', content: null }]);
  });

  it('requests the history of an unrecorded text edit only for the full proposal', () => {
    const { installed, captured, core } = replacedCard();
    const release = { ...installed, document: {
      ...installed.document,
      entries: {
        ...installed.document.entries,
        'entry_019ac375-2a81-7c02-9019-7ed13a459267': { type: 'worldbook', operation: 'replace', target: loreTarget,
          textPatch: { baseVersion: '5.1.0', baseHash: HASH, diff: '@@ -0,0 +1 @@\n+Intro\n' } },
      },
    } };
    const closure = { releases: [release] } as unknown as HydratedReleaseDocumentClosureV1;
    const bound = bindInstalledReplacements(captured, closure);
    expect(workshopPreviewTextBaseRequests(closure, core, bound).cards.size).toBe(0);
    expect(workshopPreviewTextBaseRequests(closure, core, 'proposal').cards.get('5.1.0')).toEqual(new Set([LORE_ID]));
  });

  it('uses only recorded declarations for a partial installation and all signed declarations for the proposal', () => {
    const { installed, captured, core } = replacedCard();
    const release = { ...installed, document: {
      ...installed.document,
      entries: {
        ...installed.document.entries,
        'entry_019ac375-2a81-7c02-9019-7ed13a459267': {
          type: 'worldbook', operation: 'replace', target: loreTarget,
          patch: [{ op: 'replace', path: '/worldbook/constant', value: true }],
        },
      },
    } } as LocalPreviewReplacementRelease;
    const closure = { releases: [release] } as unknown as HydratedReleaseDocumentClosureV1;
    const actual = workshopPreviewInstalledReplacements({ snapshot: captured, core, closure });
    expect(actual?.targets[0]?.content).toEqual(withContent('Patched lore'));
    const proposed = analyzeLocalPreviewReplacements({ core, releases: [release], installed: actual });
    expect(proposed.targets[0]?.content).toMatchObject({ worldbook: { constant: true } });
  });

  it('keeps the recorded owner version on the installed target and rewrites it from the new original', async () => {
    const { installed, captured, core, closure } = replacedCard();
    const actual = workshopPreviewInstalledReplacements({ snapshot: captured, core, closure });
    expect(actual?.targets).toEqual([expect.objectContaining({ target: loreTarget, ownerVersion: '5.1.0' })]);

    const proposed = analyzeLocalPreviewReplacements({ core, releases: [installed] });
    expect(proposed.targets).toEqual([expect.objectContaining({ ownerVersion: '5.2.0', content: withContent('Patched lore') })]);
    // The unpatched record differs from the expected content, yet it is no local edit to keep or restore.
    const observed = workshopPreviewReplacementObservations({
      snapshot: captured,
      core,
      installed: actual,
      comparisons: compareLocalPreviewReplacements(actual, proposed),
      packageContent: new Map(),
    });
    expect(observed.get('daoyuan.core\u0000' + LORE_ID)).toBe('owner-changed');

    const plan = await planWorkshopPreviewReplacements({
      core, source: ledger('1.0.0', '5.1.0'), releases: [installed], analysis: proposed,
    });
    expect(plan).toMatchObject({
      status: 'planned',
      replacements: [{ target: loreTarget, contentSha256: await workshopReplacementContentSha256({
        target: loreTarget, kind: 'worldbook', content: withContent('Patched lore'),
      }) }],
    });
  });

  it('compares local edits while the owner version stays', () => {
    const { installed, core } = replacedCard();
    const captured = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_same_card',
      cardName: 'Fixture card',
      worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry('Core Lore', 'My local edit') }],
      installation: {
        installationId: '01890d57-02d8-4cc1-98a1-123456789777',
        revision: 2,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
        planHash: '6'.repeat(64),
        packages: [],
        replacements: [...ledger('1.0.0')],
      },
    });
    const proposed = analyzeLocalPreviewReplacements({ core, releases: [installed] });
    const observed = workshopPreviewReplacementObservations({
      snapshot: captured,
      core: createLocalPreviewCoreReplacementSource(binding('modified'), captured, documentOriginals),
      installed: proposed,
      comparisons: compareLocalPreviewReplacements(proposed, proposed),
      packageContent: new Map(),
    });
    expect(observed.get('daoyuan.core\u0000' + LORE_ID)).toBe('modified');
  });
});

describe('legacy Workshop templates in character-pool slots', () => {
  const coreVersion = '5.5.7';
  const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0]!;
  const target = { packageId: 'daoyuan.core', entryId: slot.sourceEntryId } as const;
  const original = { findRegex: '[slot]', replaceString: 'Card pool', placement: [2] };
  const [findRegex, replaceString] = workshopCharacterPoolSlotPatch(coreVersion, 0);
  const patched = { ...original, findRegex: findRegex.value, replaceString: replaceString.value };
  const adopted = {
    target, kind: 'regex', ownerVersion: coreVersion, status: 'merged', changes: [], content: patched,
    declarations: [{ packageId: injectionId, version: coreVersion, entryId: slot.sourceEntryId }],
  } as unknown as LocalPreviewReplacementTarget;

  // A captured slot body judged the way the core source compares controlled content.
  function observe(captured: Record<string, unknown>) {
    const core = {
      original: () => original,
      compare: (_entryId: string, expected: unknown) => JSON.stringify(expected) === JSON.stringify(captured) ? 'exact' : 'modified',
    } as unknown as Parameters<typeof workshopPreviewReplacementObservations>[0]['core'];
    return workshopPreviewReplacementObservations({
      snapshot: null, core, installed: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1, packageContent: new Map(),
      comparisons: new Map([['daoyuan.core\u0000' + slot.sourceEntryId, { before: null, after: adopted }]]) as never,
    }).get('daoyuan.core\u0000' + slot.sourceEntryId);
  }

  it.each([
    ['the current template', patched],
    ['a superseded template', { ...patched, replaceString: workshopCharacterPoolSupersededReplaceStrings(coreVersion, 0)[0]! }],
    ['a superseded template on an early card', { ...original, replaceString: workshopCharacterPoolSupersededReplaceStrings(coreVersion, 0)[0]! }],
  ])('reads %s the retired component left as no local edit', (_name, captured) => {
    expect(observe(captured)).toBe('exact');
  });

  it('still reports a player edit of the slot', () => {
    expect(observe({ ...original, replaceString: 'My pool' })).toBe('modified');
  });

  it('plans force-restores for legacy pool slots when injection leaves with an empty Ledger', async () => {
    const core = {
      version: coreVersion,
      definitions: new Map([[slot.sourceEntryId, { kind: 'regex' as const }]]),
      original: (entryId: string) => entryId === slot.sourceEntryId ? original : null,
      compare: (entryId: string, expected: unknown) => (
        entryId === slot.sourceEntryId && JSON.stringify(expected) === JSON.stringify(patched) ? 'exact' as const : 'modified' as const
      ),
      history: new Map(),
    };
    const restorePlan = await planWorkshopPreviewReplacements({
      core,
      source: [],
      releases: [],
      analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
    });
    expect(restorePlan).toEqual({
      status: 'planned',
      replacements: [{
        target,
        kind: 'regex',
        declarations: [],
        write: 'restore',
        contentSha256: await workshopReplacementContentSha256({ target, kind: 'regex', content: original }),
      }],
    });
    // A capture whose Ledger already records built-in DLC membership never synthesizes legacy restores.
    expect(await planWorkshopPreviewReplacements({
      core,
      source: [],
      releases: [],
      analysis: EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
      legacyPool: false,
    })).toEqual({ status: 'planned', replacements: [] });
  });
});
