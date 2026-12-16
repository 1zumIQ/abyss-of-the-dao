import { currentTavernSnapshot, emptyTavernSnapshot } from '../../testing/tavern-snapshot';
import { describe, expect, it } from 'vitest';

import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';

import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import { createLocalPreviewDocumentCoreOriginals } from '@daoyuan/previewer/domain/core-originals';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  analyzeLocalPreviewReplacements,
  type LocalPreviewReplacementRelease,
} from '@daoyuan/previewer/domain/replacements';
import { createLocalSnapshotFromWorkshopTavern } from '@daoyuan/previewer/domain/tavern-local-snapshot';

import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';

import {
  planWorkshopPreviewReplacements,
  refreshWorkshopPreviewReplacementView,
  workshopPreviewCoreReplacementSource,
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

function loreEntry(content: string) {
  return {
    uid: 7,
    name: 'Core Lore',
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

function snapshot(content: string) {
  return createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_document_originals',
    cardName: 'Fixture card',
    worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry(content) }],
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
const documentOriginal = workshopPreviewCoreReplacementSource(binding('exact'), snapshot('Published lore'))!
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
  it('prefers a proved original and restores the others from the capture', () => {
    const fromCapture = { displayName: 'from capture' };
    const port = createLocalPreviewDocumentCoreOriginals(documentOriginals, () => fromCapture);

    expect(port({ entry: definitions[0]!, exactCapture: null })).toBe(documentOriginal);
    expect(port({ entry: { ...definitions[0]!, entryId: 'daoyuan.worldbook.other' } as CardBuiltinEntry, exactCapture: null }))
      .toBe(fromCapture);
  });

  it('keeps a patched built-in entry reconcilable and restorable', async () => {
    const patched = snapshot('Patched lore');
    // Without the document, the patched capture stands for no original.
    const captureOnly = workshopPreviewCoreReplacementSource(binding('modified'), patched);
    expect(captureOnly?.original(LORE_ID)).toBeNull();
    expect(planWorkshopPreviewReplacements({
      core: captureOnly, source: ledger('1.0.0'), releases: [], restores: new Set(),
    })).toEqual({ status: 'blocked', target: loreTarget });

    const core = workshopPreviewCoreReplacementSource(binding('modified'), patched, documentOriginals);
    expect(core?.original(LORE_ID)).toBe(documentOriginal);

    // A provider upgrade recomputes from the published original.
    const upgraded = fix('2.0.0', [{ op: 'replace', path: '/worldbook/content', value: 'Patched lore v2' }]);
    const analysis = analyzeLocalPreviewReplacements({ core, releases: [upgraded] });
    expect(analysis.issues).toEqual([]);
    expect(analysis.targets).toEqual([expect.objectContaining({ status: 'merged', expected: withContent('Patched lore v2') })]);
    const reconciled = planWorkshopPreviewReplacements({
      core, source: ledger('1.0.0'), releases: [upgraded], analysis, restores: new Set(),
    });
    expect(reconciled).toMatchObject({ status: 'planned', replacements: [{ target: loreTarget, write: 'reconcile' }] });

    // The last patch goes: the plan restores the document's original, whose
    // expected-content hash is the one the Tavern host derives from the same document.
    const removal = planWorkshopPreviewReplacements({ core, source: ledger('2.0.0'), releases: [], restores: new Set() });
    expect(removal).toEqual({
      status: 'planned',
      replacements: [{
        target: loreTarget, kind: 'worldbook', declarations: [], content: documentOriginal, write: 'reconcile',
      }],
    });
    if (removal.status !== 'planned') throw new Error('Expected a planned removal');
    expect(await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: removal.replacements[0]!.content }))
      .toBe(await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: structuredClone(documentOriginal) }));
  });
});

it('reuses signed results on restore and undo, but invalidates them when the selected version changes', async () => {
  const captured = snapshot('My edit');
  const card = binding('modified');
  const core = workshopPreviewCoreReplacementSource(card, captured, documentOriginals);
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
  expect(restored.preview.proposed).toBe(first.preview.proposed);
  expect(restored.plan.contentSha256).toBe(first.plan.contentSha256);
  expect(restored.plan.planned).toMatchObject({ replacements: [{ write: 'restore' }] });
  const undo = await refreshWorkshopPreviewReplacementView({ ...input, previous: { ...previous, replacementView: restored } });
  expect(undo.plan.planned).toMatchObject({ replacements: [{ write: 'reconcile' }] });
  const upgraded = await refreshWorkshopPreviewReplacementView({ ...input, previous, proposal: proposal('2.0.0') });
  expect(upgraded.plan.planned).toMatchObject({ replacements: [{ content: withContent('2.0.0') }] });
  expect(upgraded.plan.contentSha256.get(key)).not.toBe(first.plan.contentSha256.get(key));
});

it('skips restoration when an owner upgrade removes the patched addition', () => {
  const ownerId = 'dlc:daoyuan.lore';
  const entryId = 'entry_019ac375-2a81-7c02-9019-7ed13a459252';
  const owner = fix('2.0.0', []);
  const source = [{ ...ledger('1.0.0')[0]!, target: { packageId: ownerId, entryId }, ownerVersion: '1.0.0' }];
  const release = { ...owner, packageId: ownerId, document: { ...owner.document, entries: {} } };
  expect(planWorkshopPreviewReplacements({
    core: null, source, releases: [release], restores: new Set(),
  })).toEqual({ status: 'planned', replacements: [] });
});

it('blocks removing the last core patch when the card is unavailable', () => {
  expect(planWorkshopPreviewReplacements({ core: null, source: ledger('1.0.0'), releases: [], restores: new Set() }))
    .toMatchObject({ status: 'blocked', target: loreTarget });
});

describe('a card replaced while patches remain', () => {
  /** The card as 5.2.0, whose Ledger records the patch computed on the earlier core 5.1.0. */
  function replacedCard() {
    const installed = fix('1.0.0', [{ op: 'replace', path: '/worldbook/content', value: 'Patched lore' }]);
    const captured = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_replaced_card',
      cardName: 'Fixture card',
      // The new card's record is its own unpatched original.
      worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry('Published lore') }],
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
        }],
        replacements: [...ledger('1.0.0', '5.1.0')],
      },
    });
    const core = workshopPreviewCoreReplacementSource(binding('exact'), captured, documentOriginals);
    const closure = { releases: [installed] } as unknown as HydratedReleaseDocumentClosureV1;
    return { installed, captured, core, closure };
  }

  it('keeps the recorded owner version on the installed target and rewrites it from the new original', async () => {
    const { installed, captured, core, closure } = replacedCard();
    const actual = workshopPreviewInstalledReplacements({ snapshot: captured, core, closure });
    expect(actual?.targets).toEqual([expect.objectContaining({ target: loreTarget, ownerVersion: '5.1.0' })]);

    const proposed = analyzeLocalPreviewReplacements({ core, releases: [installed] });
    expect(proposed.targets).toEqual([expect.objectContaining({ ownerVersion: '5.2.0', expected: withContent('Patched lore') })]);
    // The unpatched record differs from the expected content, yet it is no local edit to keep or restore.
    const observed = workshopPreviewReplacementObservations({
      snapshot: captured,
      binding: binding('exact'),
      core,
      installed: actual,
      proposed,
      packageContent: new Map(),
    });
    expect(observed.get('daoyuan.core\u0000' + LORE_ID)).toBe('owner-changed');

    const plan = planWorkshopPreviewReplacements({
      core, source: ledger('1.0.0', '5.1.0'), releases: [installed], analysis: proposed, restores: new Set(),
    });
    expect(plan).toMatchObject({
      status: 'planned',
      replacements: [{ target: loreTarget, write: 'reconcile', content: withContent('Patched lore') }],
    });
    if (plan.status !== 'planned') throw new Error('Expected a plan');
    // The host derives the same hash from the same verified original and patch.
    expect(await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: plan.replacements[0]!.content }))
      .toBe(await workshopReplacementContentSha256({ target: loreTarget, kind: 'worldbook', content: withContent('Patched lore') }));
  });

  it('compares local edits while the owner version stays', () => {
    const { installed, core } = replacedCard();
    const captured = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_same_card',
      cardName: 'Fixture card',
      worldbookEntries: [{ sourceId: 'worldbook_source_0', source: 'primary', managed: null, entry: loreEntry('My local edit') }],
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
      binding: binding('modified'),
      core,
      installed: proposed,
      proposed,
      packageContent: new Map(),
    });
    expect(observed.get('daoyuan.core\u0000' + LORE_ID)).toBe('differs');
  });
});
