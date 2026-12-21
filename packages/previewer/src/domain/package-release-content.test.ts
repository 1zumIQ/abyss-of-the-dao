import { localCardSnapshot } from '../../testing/card';
import { emptyTavernSnapshot } from '../../testing/tavern-snapshot';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';

import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import {
  workshopDymodRegexEntrySchemaV1,
  workshopDymodWorldbookEntrySchemaV1,
} from '@daoyuan/domain/dymod/contracts';

import {
  decodeReleaseDocumentWire,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  createLocalPreviewGraphViewModelV1,
  createLocalPreviewInteractionProjectionV1,
} from '@daoyuan/previewer/view-model';

import type { InstalledPackageReleaseRecognitionV1 } from './installed-package-recognition';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1, type LocalSnapshotV1 } from './local-snapshot';
import { createLocalPreviewDiffV1 } from './diff';
import { createLocalPreviewProposalStateV1 } from './proposal';
import {
  LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1,
  LocalPreviewPackageContentInvariantError,
  applyLocalPreviewPackageContentOperationV1,
  createLocalPreviewPackageContentStateV1,
  hasLocalPreviewPackageContentChangesV1,
  hasLocalPreviewPackageWorkspaceChangesV1,
  localPreviewPackageContentEntryDetailSchemaV1,
  projectLocalPreviewPackageBodyIntentV1,
  projectLocalPreviewPackageContentEntryDetailV1,
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
} from './package-release-content';
import type { HydratedReleaseDocumentV1 } from './release-document-closure';
import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

// Counts how often detail projection formats a value.
vi.mock('@daoyuan/schema/canonical-json', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/schema/canonical-json')>();
  return { ...original, canonicalizeJson: vi.fn(original.canonicalizeJson) };
});

const restoreEntryOriginal = (
  state: LocalPreviewPackageContentStateV1,
  entryId: string,
) => applyLocalPreviewPackageContentOperationV1(state, {
  kind: 'restore-entry-original',
  entryId,
});
const restoreAllOriginal = (state: LocalPreviewPackageContentStateV1) => (
  applyLocalPreviewPackageContentOperationV1(state, { kind: 'restore-package-original' })
);
const enableEntry = (state: LocalPreviewPackageContentStateV1, entryId: string) =>
  synchronizeLocalPreviewPackageContentSwitchesV1(state, state.entries.map(entry => ({
    entryId: entry.entryId, enabled: entryId === entry.entryId ? true : entry.proposed.enabled,
  })));

const PACKAGE_ID = 'dlc:daoyuan.content_fixture';
const VERSION = '1.2.3';
const HASH = 'a'.repeat(64);
const WORLDBOOK_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000001';
const CHARACTER_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000002';
const REGEX_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000003';
const REGEX_SOURCE_ID = '00000000-0000-4000-8000-000000000003';

function worldbookSource(overrides: Readonly<Record<string, unknown>> = {}) {
  const worldbook = createDymodTestWorldbook();
  return {
    ...worldbook,
    id: 12,
    keys: ['DaoYuan'],
    comment: 'Release title',
    content: 'Original body',
    extensions: { ...worldbook.extensions, delay_until_recursion: true },
    ...overrides,
  };
}

function regexSource(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    id: REGEX_SOURCE_ID,
    scriptName: 'Release title',
    disabled: false,
    runOnEdit: false,
    findRegex: 'fixture',
    trimStrings: [],
    replaceString: 'Original replacement',
    placement: [1],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
    ...overrides,
  };
}

function releaseDocument(titles: Readonly<{
  worldbook?: string;
  regex?: string;
}> = {}, regex: Readonly<Record<string, unknown>> = {}): ReleaseDocument {
  return decodeReleaseDocumentWire({
    schemaVersion: 1,
    package: {
      type: 'dlc',
      id: PACKAGE_ID,
      name: 'daoyuan.content_fixture',
      version: VERSION,
      displayName: 'Content fixture',
    },
    summary: 'Content comparison fixture',
    tags: ['story'],
    artifact: {
      sha256: HASH,
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [WORLDBOOK_ENTRY_ID]: {
        type: 'worldbook',
        defaultEnabled: true,
        content: {
          displayName: titles.worldbook ?? 'Worldbook release label',
          worldbook: worldbookSource({ comment: 'Release title' }),
          images: [],
        },
      },
      [CHARACTER_ENTRY_ID]: {
        type: 'character',
        defaultEnabled: true,
        content: {
          displayName: 'Character release label',
          worldbook: worldbookSource({
            id: 13,
            comment: 'Character release title',
            content: 'Original character body',
          }),
          images: [],
        },
      },
      [REGEX_ENTRY_ID]: {
        type: 'regex',
        defaultEnabled: true,
        content: regexSource({ scriptName: titles.regex ?? 'Release title', ...regex }),
      },
    },
    ordering: {
      worldbookOrder: [WORLDBOOK_ENTRY_ID, CHARACTER_ENTRY_ID],
      regexOrder: [REGEX_ENTRY_ID],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

function localWorldbook(
  marker: string,
  overrides: Readonly<Record<string, unknown>> = {},
) {
  const release = worldbookSource();
  return {
    ...release,
    id: 991,
    comment: marker,
    enabled: false,
    localOnly: 'must stay local',
    extensions: {
      ...release.extensions,
      localOnly: 'preserve nested local extension',
    },
    ...overrides,
  };
}

function snapshot(options: Readonly<{
  invalidWorldbookBody?: boolean;
}> = {}): LocalSnapshotV1 {
  const worldbooks = [
    localWorldbook(
      '[DLC][private worldbook marker]',
      options.invalidWorldbookBody ? { keys: null } : {},
    ),
    localWorldbook('[DLC][private character marker]', {
      content: 'Privately modified character body',
    }),
  ];
  const regexes = [regexSource({
    id: '00000000-0000-4000-8000-000000000099',
    scriptName: '[DLC][private regex marker]',
    disabled: true,
    replaceString: `Privately modified ${'界'.repeat(2_000)} tail-secret`,
    localOnly: 'must stay local',
  })];
  return localCardSnapshot('Fixture card', worldbooks, regexes);
}

function recognition(
  omittedEntryId?: string,
): InstalledPackageReleaseRecognitionV1 {
  const claims = [
    { entryId: WORLDBOOK_ENTRY_ID, kind: 'worldbook' as const, sourceIndex: 0 },
    { entryId: CHARACTER_ENTRY_ID, kind: 'worldbook' as const, sourceIndex: 1 },
    { entryId: REGEX_ENTRY_ID, kind: 'regex' as const, sourceIndex: 0 },
  ].filter(({ entryId }) => entryId !== omittedEntryId);
  return {
    packageId: PACKAGE_ID,
    version: VERSION,
    artifactSha256Prefix: HASH.slice(0, 16),
    artifactSha256: HASH,
    status: 'available',
    analysisMode: 'full',
    entryVerification: 'release-document-required',
    entries: claims.map(({ entryId, kind, sourceIndex }) => ({
      entryId,
      sources: [{ kind, sourceIndex }],
    })),
    diagnostics: [],
  };
}

function hydratedRelease(document = releaseDocument()): HydratedReleaseDocumentV1 {
  return {
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    document,
    canonicalByteLength: 2,
    canonicalBytes: new TextEncoder().encode('{}'),
  };
}

function createState(omittedEntryId?: string) {
  return createLocalPreviewPackageContentStateV1({
    snapshot: snapshot(),
    recognition: recognition(omittedEntryId),
    release: hydratedRelease(),
  });
}

/** The Regex entry's local record, and optionally its signed one, with other fields as in `snapshot`. */
function createRegexState(
  local: Readonly<Record<string, unknown>>,
  signed: Readonly<Record<string, unknown>> = {},
) {
  return createLocalPreviewPackageContentStateV1({
    snapshot: localCardSnapshot('Fixture card', [localWorldbook('[DLC][a]'), localWorldbook('[DLC][b]')], [{
      ...regexSource({ id: '00000000-0000-4000-8000-000000000099', scriptName: '[DLC][private regex marker]' }),
      ...local,
    }]),
    recognition: recognition(),
    release: hydratedRelease(releaseDocument({}, signed)),
  });
}

function createInvalidWorldbookState() {
  return createLocalPreviewPackageContentStateV1({
    snapshot: snapshot({ invalidWorldbookBody: true }),
    recognition: recognition(),
    release: hydratedRelease(),
  });
}

function createTavernState(
  content = 'Original body',
  group = '',
  substituteRegex = 0,
  useGroupScoring: boolean | 'same_as_global' = false,
  ledgerRegexId: string | null = null,
) {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(worldbookSource({
    content,
    extensions: {
      ...worldbookSource().extensions,
      group,
    },
  }));
  const regex = workshopDymodRegexEntrySchemaV1.parse(regexSource({
    substituteRegex,
  }));
  const marker = '[DLC][Content fixture][1.2.3]'
    + `[${PACKAGE_ID}#${HASH.slice(0, 16)}][${WORLDBOOK_ENTRY_ID}]`;
  const local = createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_0123456789',
    cardName: 'Fixture card',
    installation: ledgerRegexId === null ? null : {
      installationId: '01890d57-02d8-4cc1-98a1-123456789401',
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'c'.repeat(64),
      },
      planHash: '6'.repeat(64),
      packages: [{
        packageId: PACKAGE_ID,
        displayName: 'Content fixture',
        version: VERSION,
        artifactSha256: HASH,
        releaseDocumentSha256: 'b'.repeat(64),
        installationOwnership: 'manual',
        entries: [{
          entryId: REGEX_ENTRY_ID,
          kind: 'regex',
          regexId: ledgerRegexId,
        }],
      }],
    },
    worldbookEntries: [{
      sourceId: 'source_0123456789',
      source: 'managed-additional',
      managed: null,
      entry: {
        uid: 37,
        ...projectWorkshopDymodWorldbookToTavernV2(source, marker, true),
        useGroupScoring,
      },
    }],
    regexes: [{
      sourceId: 'regex-source_0123456789',
      managed: null,
      regex: projectWorkshopDymodRegexToTavernV2(
        regex,
        '[DLC][Content fixture Regex]',
        REGEX_SOURCE_ID,
        true,
      ),
    }],
  });
  return createLocalPreviewPackageContentStateV1({
    snapshot: local,
    recognition: {
      ...recognition(),
      entries: [{
        entryId: WORLDBOOK_ENTRY_ID,
        sources: [{ kind: 'worldbook', sourceIndex: 0 }],
      }, {
        entryId: REGEX_ENTRY_ID,
        sources: [{ kind: 'regex', sourceIndex: 0 }],
      }],
    },
    release: hydratedRelease(),
  });
}

function expectInvariant(
  operation: () => unknown,
  code: LocalPreviewPackageContentInvariantError['code'],
) {
  expect(operation).toThrow(expect.objectContaining({ code }));
}

describe('local PackageRelease controlled content', () => {
  it('compares Tavern installs by normalized observable content', () => {
    const exact = projectLocalPreviewPackageContentInventoryV1(
      createTavernState(),
    );
    const modified = projectLocalPreviewPackageContentInventoryV1(
      createTavernState('Locally modified body'),
    );
    const regrouped = projectLocalPreviewPackageContentInventoryV1(
      createTavernState('Original body', '欧阳灵'),
    );
    const substitutionChanged = projectLocalPreviewPackageContentInventoryV1(
      createTavernState('Original body', '', 2),
    );

    expect(exact.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({
        actualContentStatus: 'exact',
        diagnostics: [],
      });
    expect(modified.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({
        actualContentStatus: 'modified-package-content',
      });
    expect(regrouped.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({ actualContentStatus: 'modified-package-content' });
    expect(substitutionChanged.entries.find(
      ({ entryId }) => entryId === REGEX_ENTRY_ID,
    )).toMatchObject({ actualContentStatus: 'modified-package-content' });
  });

  it('restores a Regex whose Ledger record names another, absent ID', () => {
    const regexBody = (state: LocalPreviewPackageContentStateV1) => (
      projectLocalPreviewPackageBodyIntentV1(state).entries.find(
        ({ entryId }) => entryId === REGEX_ENTRY_ID,
      )?.body
    );

    expect(regexBody(createTavernState(
      'Original body',
      '',
      0,
      false,
      '00000000-0000-4000-8000-000000000099',
    ))).toEqual({ mode: 'restore-signed' });
    expect(regexBody(createTavernState(
      'Original body',
      '',
      0,
      false,
      REGEX_SOURCE_ID,
    ))).toEqual({ mode: 'preserve-current' });
    expect(regexBody(createTavernState())).toEqual({ mode: 'preserve-current' });
  });

  it('distinguishes inherited and explicitly disabled group scoring', () => {
    const disabled = projectLocalPreviewPackageContentInventoryV1(
      createTavernState('Original body', '', 0, false),
    );
    const inherited = projectLocalPreviewPackageContentInventoryV1(
      createTavernState('Original body', '', 0, 'same_as_global'),
    );

    expect(disabled.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({ actualContentStatus: 'exact' });
    expect(inherited.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({ actualContentStatus: 'modified-package-content' });
  });

  it('projects an inherited-to-explicit group-scoring restore as a body change', () => {
    const restored = restoreEntryOriginal(
      createTavernState('Original body', '', 0, 'same_as_global'),
      WORLDBOOK_ENTRY_ID,
    );
    const inventory = projectLocalPreviewPackageContentInventoryV1(restored);

    expect(inventory.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID))
      .toMatchObject({
        actualContentStatus: 'modified-package-content',
        proposedContentStatus: 'exact',
        contentChangedFromActual: true,
      });
    expect(projectLocalPreviewPackageBodyIntentV1(restored).entries.find(
      ({ entryId }) => entryId === WORLDBOOK_ENTRY_ID,
    )).toEqual({
      entryId: WORLDBOOK_ENTRY_ID,
      kind: 'worldbook',
      body: { mode: 'restore-signed' },
    });
    expect(hasLocalPreviewPackageContentChangesV1(inventory)).toBe(true);
    expect(hasLocalPreviewPackageWorkspaceChangesV1(inventory)).toBe(true);

    const unchangedInventory = projectLocalPreviewPackageContentInventoryV1(
      restoreEntryOriginal(
        createTavernState('Original body', '', 0, false),
        WORLDBOOK_ENTRY_ID,
      ),
    );
    expect(unchangedInventory.entries.find(
      ({ entryId }) => entryId === WORLDBOOK_ENTRY_ID,
    )).toMatchObject({
      actualContentStatus: 'exact',
      proposedContentStatus: 'exact',
      contentChangedFromActual: false,
    });
    expect(hasLocalPreviewPackageContentChangesV1(unchangedInventory)).toBe(false);
  });

  it('compares normalized bodies while excluding locator, title, switch, and local extras', () => {
    const state = createState();
    const inventory = projectLocalPreviewPackageContentInventoryV1(state);
    const bodyIntent = projectLocalPreviewPackageBodyIntentV1(state);

    expect(inventory.entries).toEqual([
      expect.objectContaining({
        entryId: WORLDBOOK_ENTRY_ID,
        title: 'Worldbook release label',
        actualContentStatus: 'exact',
        actualEnabled: false,
        defaultEnabled: true,
        diagnostics: [],
      }),
      expect.objectContaining({
        entryId: CHARACTER_ENTRY_ID,
        kind: 'character',
        title: 'Character release label',
        actualContentStatus: 'modified-package-content',
      }),
      expect.objectContaining({
        entryId: REGEX_ENTRY_ID,
        title: 'Release title',
        actualContentStatus: 'modified-package-content',
        actualEnabled: false,
      }),
    ]);
    const publicInventory = JSON.stringify(inventory);
    expect(publicInventory).not.toContain('private worldbook marker');
    expect(publicInventory).not.toContain('Privately modified');
    expect(publicInventory).not.toContain('sourceIndex');
    expect(bodyIntent.entries).toEqual(state.entries.map(({ entryId, kind }) => ({
      entryId,
      kind,
      body: { mode: 'preserve-current' },
    })));
    expect(JSON.stringify(bodyIntent)).not.toContain('Privately modified');
    expect(JSON.stringify(bodyIntent)).not.toContain('Original body');
  });

  it('preserves boundary-sized release titles through inventory and interaction projections', () => {
    const worldbookTitle = '界'.repeat(IMAGE_NAME_MAX_LENGTH);
    const regexTitle = `${'界'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH - 2)}🌌`;
    const release = hydratedRelease(releaseDocument({
      worldbook: worldbookTitle,
      regex: regexTitle,
    }));
    const contentState = createLocalPreviewPackageContentStateV1({
      snapshot: snapshot(),
      recognition: recognition(),
      release,
    });
    const inventory = projectLocalPreviewPackageContentInventoryV1(contentState);
    expect(inventory.entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID)?.title)
      .toBe(worldbookTitle);
    expect(inventory.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)?.title)
      .toBe(regexTitle);

    const selectedRelease = {
      version: VERSION,
      artifactSha256: HASH,
      availability: 'available' as const,
    };
    const proposal = createLocalPreviewProposalStateV1({
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
      regexExecution: null,
      scriptExecution: null,
      cardContext: 'unsupported-card',
      coreVersion: null,
      cardManifestHash: null,
      closureStatus: 'complete',
      core: null,
      packages: [{
        kind: 'package',
        id: PACKAGE_ID,
        packageType: 'dlc',
        installationOwnership: 'manual',
        selectedRelease,
        observedReleases: [selectedRelease],
        entries: inventory.entries.map((entry) => ({
          entryId: entry.entryId,
          kind: entry.kind,
          enabled: entry.actualEnabled,
          effectiveEnabled: entry.actualEnabled,
          defaultEnabled: entry.defaultEnabled,
          bindingStatus: 'recognized',
          diagnostics: [],
        })),
        diagnostics: [],
      }],
      diagnostics: [],
    });
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: { status: 'no-verdict', verdict: null, reason: 'resolution-incomplete', diagnosticCodes: [] },
      readOnly: false,
    });
    for (const includeInventory of [true, false]) {
      const projection = createLocalPreviewInteractionProjectionV1({
        state: proposal,
        graph,
        packageContent: new Map(includeInventory ? [[`${PACKAGE_ID}\u0000${VERSION}`, inventory]] : []),
        closure: {
          status: 'complete',
          registryIndexIdentity: { sha256: HASH, byteLength: 2 },
          releases: [release],
          withdrawn: [],
          usage: { releases: 1, releaseDocumentBytes: 2, entries: inventory.entries.length },
        },
        readOnly: false,
      });
      const entries = projection.nodes[0]?.entries ?? [];
      expect(entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)?.title).toBe(regexTitle);
      if (includeInventory) {
        expect(entries.find(({ entryId }) => entryId === WORLDBOOK_ENTRY_ID)?.title)
          .toBe(worldbookTitle);
      }
    }
  });

  it('restores one controlled body without changing its marker or current switch', () => {
    const before = createState();
    const restored = restoreEntryOriginal(
      before,
      CHARACTER_ENTRY_ID,
    );
    const beforeEntry = before.entries.find(({ entryId }) => entryId === CHARACTER_ENTRY_ID)!;
    const restoredEntry = restored.entries.find(({ entryId }) => (
      entryId === CHARACTER_ENTRY_ID
    ))!;

    expect(restoredEntry.proposed).toMatchObject({
      enabled: false,
      contentStatus: 'exact',
      raw: {
        id: 991,
        comment: '[DLC][private character marker]',
        enabled: false,
        content: 'Original character body',
        localOnly: 'must stay local',
        extensions: { localOnly: 'preserve nested local extension' },
      },
    });
    expect(restoredEntry.proposedBodyMode).toBe('restore-signed');
    expect(beforeEntry.actual.raw).toMatchObject({
      content: 'Privately modified character body',
      enabled: false,
    });
    expect(beforeEntry.proposed.raw).toBe(beforeEntry.actual.raw);

    const inventory = projectLocalPreviewPackageContentInventoryV1(restored);
    expect(inventory.entries.find(({ entryId }) => entryId === CHARACTER_ENTRY_ID))
      .toMatchObject({
        proposedContentStatus: 'exact',
        contentChangedFromActual: true,
        proposedEnabled: false,
        switchChangedFromActual: false,
      });
  });

  it('synchronizes a proposed switch independently of restoring a modified body', () => {
    const before = createState();
    const reset = enableEntry(
      before,
      CHARACTER_ENTRY_ID,
    );
    const entry = reset.entries.find(({ entryId }) => entryId === CHARACTER_ENTRY_ID)!;

    expect(entry.proposed).toMatchObject({
      enabled: true,
      contentStatus: 'modified',
      raw: {
        enabled: true,
        content: 'Privately modified character body',
      },
    });
    expect(entry.proposedBodyMode).toBe('preserve-current');
    expect(projectLocalPreviewPackageContentInventoryV1(reset).entries.find(
      ({ entryId }) => entryId === CHARACTER_ENTRY_ID,
    )).toMatchObject({
      contentChangedFromActual: false,
      switchChangedFromActual: true,
    });

    const restoredThenReset = enableEntry(
      restoreEntryOriginal(before, CHARACTER_ENTRY_ID),
      CHARACTER_ENTRY_ID,
    );
    expect(restoredThenReset.entries.find(
      ({ entryId }) => entryId === CHARACTER_ENTRY_ID,
    )).toMatchObject({
      proposedBodyMode: 'restore-signed',
      proposed: { contentStatus: 'exact', enabled: true },
    });
  });

  it('does not infer a body change from switch-only edits to invalid local content', () => {
    const reset = enableEntry(
      createInvalidWorldbookState(),
      WORLDBOOK_ENTRY_ID,
    );
    const resetInventory = projectLocalPreviewPackageContentInventoryV1(reset);

    expect(resetInventory.entries.find(
      ({ entryId }) => entryId === WORLDBOOK_ENTRY_ID,
    )).toMatchObject({
      contentChangedFromActual: false,
      switchChangedFromActual: true,
    });
    expect(hasLocalPreviewPackageContentChangesV1(resetInventory)).toBe(false);
    expect(hasLocalPreviewPackageWorkspaceChangesV1(resetInventory)).toBe(true);
    expectInvariant(
      () => projectLocalPreviewPackageBodyIntentV1(reset),
      'BODY_INTENT_INVALID',
    );

    const reverted = synchronizeLocalPreviewPackageContentSwitchesV1(reset, [
      { entryId: WORLDBOOK_ENTRY_ID, enabled: false },
      { entryId: CHARACTER_ENTRY_ID, enabled: false },
      { entryId: REGEX_ENTRY_ID, enabled: false },
    ]);
    const revertedInventory = projectLocalPreviewPackageContentInventoryV1(reverted);
    expect(revertedInventory.entries.find(
      ({ entryId }) => entryId === WORLDBOOK_ENTRY_ID,
    )).toMatchObject({
      contentChangedFromActual: false,
      switchChangedFromActual: false,
    });
    expect(hasLocalPreviewPackageWorkspaceChangesV1(revertedInventory)).toBe(false);
    expectInvariant(
      () => projectLocalPreviewPackageBodyIntentV1(reverted),
      'BODY_INTENT_INVALID',
    );
  });

  it('restores only modified, readable package bodies and keeps their switches', () => {
    const restored = restoreAllOriginal(createState());

    expect(restored.entries.map(({ proposed }) => proposed.contentStatus)).toEqual([
      'exact',
      'exact',
      'exact',
    ]);
    expect(restored.entries.map(({ proposedBodyMode }) => proposedBodyMode)).toEqual([
      'preserve-current',
      'restore-signed',
      'restore-signed',
    ]);
    expect(restored.entries.map(({ proposed }) => proposed.enabled)).toEqual([
      false,
      false,
      false,
    ]);
    expect(restored.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)?.proposed.raw)
      .toMatchObject({
        scriptName: '[DLC][private regex marker]',
        disabled: true,
        replaceString: 'Original replacement',
        localOnly: 'must stay local',
      });

    const partial = restoreAllOriginal(createState(REGEX_ENTRY_ID));
    expect(partial.entries.find(({ entryId }) => entryId === CHARACTER_ENTRY_ID)
      ?.proposed.contentStatus).toBe('exact');
    expect(partial.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)
      ?.proposed.raw).toBeNull();
  });

  it('synchronizes an exact Proposal switch projection without touching content', () => {
    const before = restoreEntryOriginal(
      createState(),
      REGEX_ENTRY_ID,
    );
    const synchronized = synchronizeLocalPreviewPackageContentSwitchesV1(before, [
      { entryId: REGEX_ENTRY_ID, enabled: true },
      { entryId: WORLDBOOK_ENTRY_ID, enabled: true },
      { entryId: CHARACTER_ENTRY_ID, enabled: false },
    ]);

    expect(synchronized.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)?.proposed)
      .toMatchObject({
        enabled: true,
        contentStatus: 'exact',
        raw: {
          disabled: false,
          replaceString: 'Original replacement',
        },
      });
    expect(synchronized.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)
      ?.proposedBodyMode).toBe('restore-signed');
    expect(projectLocalPreviewPackageContentInventoryV1(synchronized).entries.find(
      ({ entryId }) => entryId === REGEX_ENTRY_ID,
    )).toMatchObject({ proposedEnabled: true, switchChangedFromActual: true });

    expectInvariant(
      () => synchronizeLocalPreviewPackageContentSwitchesV1(before, [
        { entryId: REGEX_ENTRY_ID, enabled: true },
      ]),
      'SWITCH_IDENTITY_MISMATCH',
    );
    expectInvariant(
      () => synchronizeLocalPreviewPackageContentSwitchesV1(before, [
        { entryId: REGEX_ENTRY_ID, enabled: true },
        { entryId: REGEX_ENTRY_ID, enabled: false },
        { entryId: CHARACTER_ENTRY_ID, enabled: true },
      ]),
      'SWITCH_IDENTITY_MISMATCH',
    );

    const unavailable = createState(REGEX_ENTRY_ID);
    const recovered = synchronizeLocalPreviewPackageContentSwitchesV1(
      unavailable,
      unavailable.entries.map(({ entryId }) => ({ entryId, enabled: true })),
    );
    expect(recovered.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID))
      .toBe(unavailable.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID));
  });

  it('projects a selected entry as a strictly bounded field-level envelope', () => {
    const state = createState();
    const detail = projectLocalPreviewPackageContentEntryDetailV1(state, REGEX_ENTRY_ID);
    const replacement = detail.fields.find(({ fieldId }) => (
      fieldId === 'regex.replaceString'
    ))!;

    expect(localPreviewPackageContentEntryDetailSchemaV1.parse(detail)).toEqual(detail);
    expect(detail.fields).toHaveLength(10);
    expect(detail.usage.previewUtf8Bytes).toBeLessThanOrEqual(
      LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.totalPreviewUtf8Bytes,
    );
    expect(replacement).toMatchObject({
      actualChangedFromOriginal: true,
      proposedChangedFromOriginal: true,
      proposedChangedFromActual: false,
      actual: { status: 'value', truncated: true },
      original: { status: 'value', truncated: false },
      proposed: { status: 'value', truncated: true },
      truncated: true,
    });
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain('private regex marker');
    expect(serialized).not.toContain(REGEX_SOURCE_ID);
    expect(serialized).not.toContain('sourceIndex');
    expect(serialized).not.toContain('tail-secret');
  });

  it('previews a large field from one bounded encoding without splitting a scalar', () => {
    // 1 MiB of one-, three- and four-byte scalars.
    const body = '中a😃'.repeat(131_072);
    const state = enableEntry(createRegexState({ replaceString: body, disabled: true }), REGEX_ENTRY_ID);
    expect(state.entries.find(({ entryId }) => entryId === REGEX_ENTRY_ID)!.proposed.raw)
      .toMatchObject({ disabled: false, replaceString: body });
    const encode = vi.spyOn(TextEncoder.prototype, 'encode');
    vi.mocked(canonicalizeJson).mockClear();

    const detail = projectLocalPreviewPackageContentEntryDetailV1(state, REGEX_ENTRY_ID);

    expect(encode).not.toHaveBeenCalled();
    encode.mockRestore();
    // A switch-only proposal keeps the value, which is formatted once.
    expect(vi.mocked(canonicalizeJson).mock.calls.filter(([value]) => value === body)).toHaveLength(1);
    // The opening quote and 47 repetitions take 377 bytes; the next emoji would end at byte 385.
    const preview = { status: 'value', preview: `"${'中a😃'.repeat(47)}中a`, utf8Bytes: 381, truncated: true };
    expect(detail.fields.find(({ fieldId }) => fieldId === 'regex.replaceString')).toEqual(expect.objectContaining({
      actual: preview,
      proposed: preview,
      actualChangedFromOriginal: true,
      proposedChangedFromOriginal: true,
      proposedChangedFromActual: false,
      truncated: true,
    }));
    expect(detail.usage.previewUtf8Bytes).toBe(detail.fields.reduce((total, field) => total
      + [field.actual, field.original, field.proposed]
        .reduce((sum, value) => sum + (value.status === 'value' ? value.utf8Bytes : 0), 0), 0));
  });

  it('previews the longest canonical prefix that fits, whatever the scalars and escapes', () => {
    const limit = LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes;
    const encoder = new TextEncoder();
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (replaceString) => {
      const text = JSON.stringify(replaceString);
      let expected = '';
      for (const scalar of text) {
        if (encoder.encode(expected + scalar).byteLength > limit) break;
        expected += scalar;
      }
      const { actual } = projectLocalPreviewPackageContentEntryDetailV1(createRegexState({ replaceString }), REGEX_ENTRY_ID)
        .fields.find(({ fieldId }) => fieldId === 'regex.replaceString')!;
      expect(actual).toEqual({
        status: 'value',
        preview: expected,
        utf8Bytes: encoder.encode(expected).byteLength,
        truncated: expected !== text,
      });
    }), { numRuns: 200 });
  });

  it('compares whole values behind an identical visible prefix, before and after a restore', () => {
    const prefix = 'p'.repeat(LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes);
    // The JSON card drops an undefined member, leaving the field missing.
    const state = createRegexState(
      { replaceString: `${prefix}local`, promptOnly: undefined },
      { replaceString: `${prefix}signed` },
    );
    const field = (current: LocalPreviewPackageContentStateV1, fieldId: string) => (
      projectLocalPreviewPackageContentEntryDetailV1(current, REGEX_ENTRY_ID).fields
        .find((candidate) => candidate.fieldId === fieldId)!
    );

    const before = field(state, 'regex.replaceString');
    expect(before.actual).toEqual(before.original);
    expect(before).toMatchObject({
      actualChangedFromOriginal: true,
      proposedChangedFromActual: false,
      truncated: true,
    });
    expect(field(state, 'regex.promptOnly')).toMatchObject({
      actual: { status: 'missing' },
      proposed: { status: 'missing' },
      actualChangedFromOriginal: true,
      proposedChangedFromActual: false,
    });

    const restored = restoreEntryOriginal(state, REGEX_ENTRY_ID);
    const after = field(restored, 'regex.replaceString');
    expect(after.proposed).toEqual(before.actual);
    expect(after).toMatchObject({
      actualChangedFromOriginal: true,
      proposedChangedFromOriginal: false,
      proposedChangedFromActual: true,
    });
    expect(field(restored, 'regex.promptOnly')).toMatchObject({
      actual: { status: 'missing' },
      proposed: { status: 'value', preview: 'false' },
      proposedChangedFromActual: true,
    });
  });

  it('keeps unavailable entry details opaque and rejects raw identity mismatches', () => {
    const unavailable = createState(REGEX_ENTRY_ID);
    const detail = projectLocalPreviewPackageContentEntryDetailV1(
      unavailable,
      REGEX_ENTRY_ID,
    );

    expect(detail.entry).toMatchObject({
      actualContentStatus: 'unverified',
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_UNVERIFIED',
        effect: 'blocking',
      }],
    });
    expect(detail.fields.every(({ actual, proposed }) => (
      actual.status === 'unavailable' && proposed.status === 'unavailable'
    ))).toBe(true);
    expect(detail.fields.every(({ actualChangedFromOriginal }) => (
      actualChangedFromOriginal === null
    ))).toBe(true);

    expect(projectLocalPreviewPackageBodyIntentV1(unavailable).entries)
      .toEqual(unavailable.entries
        .filter(({ entryId }) => entryId !== REGEX_ENTRY_ID)
        .map(({ entryId, kind }) => ({
          entryId,
          kind,
          body: { mode: 'preserve-current' },
        })));

    expectInvariant(
      () => createLocalPreviewPackageContentStateV1({
        snapshot: snapshot(),
        recognition: { ...recognition(), version: '9.9.9' },
        release: hydratedRelease(),
      }),
      'RELEASE_IDENTITY_MISMATCH',
    );
  });
});

describe('local PackageRelease script content', () => {
  const SCRIPT_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000004';
  const SCRIPT_HOST_ID = '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0c';
  const signedScript = {
    name: 'Status panel',
    enabled: true,
    content: 'globalThis.status = 1;',
    info: 'Shows the round',
    button: { enabled: true, buttons: [{ name: 'Refresh', visible: true }] },
    data: { round: 1 },
    export_with: { data: true, button: true },
  };

  function scriptRelease(): HydratedReleaseDocumentV1 {
    return hydratedRelease(decodeReleaseDocumentWire({
      schemaVersion: 3,
      contentVersion: 2,
      package: {
        type: 'dlc',
        id: PACKAGE_ID,
        name: 'daoyuan.content_fixture',
        version: VERSION,
        displayName: 'Content fixture',
      },
      summary: 'Content comparison fixture',
      tags: ['story'],
      artifact: { sha256: HASH, byteLength: 1_024, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      entries: {
        [SCRIPT_ENTRY_ID]: { type: 'script', defaultEnabled: true, content: signedScript },
      },
      openingPresets: {},
      ordering: {
        worldbookOrder: [],
        regexOrder: [],
        styleOrder: [],
        openingPresetOrder: [],
        scriptOrder: [SCRIPT_ENTRY_ID],
      },
      readme: null,
      styles: {},
      assets: {},
    }));
  }

  /** A Tavern capture whose installed script a running iframe has changed. */
  function scriptState(localScript: Readonly<Record<string, unknown>>) {
    const local = createLocalSnapshotFromWorkshopTavern({
      ...emptyTavernSnapshot(),
      snapshotId: 'snapshot_0123456789',
      cardName: 'Fixture card',
      unusableItems: [],
      scripts: [{
        sourceId: 'script-source_0123456789',
        managed: null,
        script: { id: SCRIPT_HOST_ID, ...signedScript, ...localScript },
      }],
      coverage: {
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: true,
        presetRegexes: true,
        runtime: true,
        extensions: true,
        regexExecution: true,
        characterScripts: true,
        scriptExecution: true,
      },
      environment: {
        runtime: { sillyTavernVersion: '1.18.0', tavernHelperVersion: '4.8.19' },
        regexExecution: { extensionEnabled: true, characterAllowed: true, activePreset: null },
        scriptExecution: { characterEnabled: true },
        extensions: [],
      },
    });
    return createLocalPreviewPackageContentStateV1({
      snapshot: local,
      recognition: {
        ...recognition(),
        entries: [{ entryId: SCRIPT_ENTRY_ID, sources: [{ kind: 'script', sourceIndex: 0 }] }],
      },
      release: scriptRelease(),
    });
  }

  it('matches an installed script exactly, whatever its host ID and switch', () => {
    const state = scriptState({ enabled: false });
    expect(projectLocalPreviewPackageContentInventoryV1(state).entries).toEqual([
      expect.objectContaining({
        kind: 'script',
        title: 'Status panel',
        actualContentStatus: 'exact',
        actualEnabled: false,
        defaultEnabled: true,
        diagnostics: [],
      }),
    ]);
    expect(projectLocalPreviewPackageBodyIntentV1(state).entries).toEqual([
      { entryId: SCRIPT_ENTRY_ID, kind: 'script', body: { mode: 'preserve-current' } },
    ]);
  });

  it('shows local script variables and buttons whole, and restores the signed values', () => {
    const state = scriptState({
      info: 'Started',
      data: { round: 9, notes: ['kept locally'] },
      button: { enabled: true, buttons: [{ name: 'Started', visible: false }] },
    });
    const [entry] = projectLocalPreviewPackageContentInventoryV1(state).entries;
    expect(entry).toMatchObject({
      actualContentStatus: 'exact',
      proposedContentStatus: 'exact',
      contentChangedFromActual: false,
      canRestoreOriginal: true,
      diagnostics: [],
    });
    const detail = projectLocalPreviewPackageContentEntryDetailV1(state, SCRIPT_ENTRY_ID);
    expect(detail.fields.map(({ fieldId }) => fieldId)).toEqual([
      'script.name',
      'script.content',
      'script.info',
      'script.button',
      'script.data',
      'script.export_with',
    ]);
    // Keys the release lacks stay visible: restoring the release removes them.
    expect(detail.fields.find(({ fieldId }) => fieldId === 'script.data')).toMatchObject({
      actual: { status: 'value', preview: '{"notes":["kept locally"],"round":9}' },
      original: { status: 'value', preview: '{"round":1}' },
      actualChangedFromOriginal: true,
    });
    expect(detail.fields.find(({ fieldId }) => fieldId === 'script.content'))
      .toMatchObject({ actualChangedFromOriginal: false });

    expect(hasLocalPreviewPackageWorkspaceChangesV1(projectLocalPreviewPackageContentInventoryV1(state))).toBe(false);
    const restored = restoreEntryOriginal(state, SCRIPT_ENTRY_ID);
    expect(projectLocalPreviewPackageBodyIntentV1(restoreAllOriginal(state)))
      .toEqual(projectLocalPreviewPackageBodyIntentV1(restored));
    expect(hasLocalPreviewPackageWorkspaceChangesV1(projectLocalPreviewPackageContentInventoryV1(restored))).toBe(true);
    expect(projectLocalPreviewPackageContentInventoryV1(restored).entries[0]).toMatchObject({
      proposedContentStatus: 'exact',
      canRestoreOriginal: false,
      contentChangedFromActual: true,
    });
    expect(projectLocalPreviewPackageBodyIntentV1(restored).entries).toEqual([
      { entryId: SCRIPT_ENTRY_ID, kind: 'script', body: { mode: 'restore-signed' } },
    ]);
    expect(projectLocalPreviewPackageContentEntryDetailV1(restored, SCRIPT_ENTRY_ID).fields
      .find(({ fieldId }) => fieldId === 'script.data'))
      .toMatchObject({
        proposed: { status: 'value', preview: '{"round":1}' },
        proposedChangedFromActual: true,
      });
  });

  it.each([
    { content: 'other code' },
    { button: { enabled: false, buttons: [] } },
    { export_with: { data: false, button: true } },
    { name: 'Renamed' },
  ])('still reports a real script edit alongside runtime changes in %j', (edit) => {
    const state = scriptState({ ...edit, data: { round: 9 }, info: 'Started' });
    expect(projectLocalPreviewPackageContentInventoryV1(state).entries[0]).toMatchObject({
      actualContentStatus: 'modified-package-content',
      diagnostics: [{ code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED', effect: 'warning' }],
    });
  });

  it('keeps the proposed switch in the script record', () => {
    const state = enableEntry(scriptState({ enabled: false }), SCRIPT_ENTRY_ID);
    expect(projectLocalPreviewPackageContentInventoryV1(state).entries[0]).toMatchObject({
      actualEnabled: false,
      proposedEnabled: true,
      switchChangedFromActual: true,
      proposedContentStatus: 'exact',
    });
  });
});
