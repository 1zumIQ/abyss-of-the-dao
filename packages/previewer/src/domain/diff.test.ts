import { describe, expect, it } from 'vitest';

import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from './actual-state';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';
import { createLocalPreviewDiffV1 } from './diff';
import { compareLocalPreviewReplacements, type LocalPreviewReplacementAnalysis } from './replacements';
import {
  createLocalPreviewProposalStateV1,
  executeLocalPreviewProposalActionV1,
  type LocalPreviewExactReleaseV1,
} from './proposal';

const PACKAGE_ID = 'dlc:daoyuan.diff';
const DEPENDENCY_ID = 'dlc:daoyuan.aaa_dependency';
const ENTRY_A = 'entry_01890d57-02d8-7cc1-98a1-123456789aba';
const ENTRY_B = 'entry_01890d57-02d8-7cc1-98a1-123456789abb';
const ENTRY_C = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const CORE_ENTRY = 'daoyuan.regex.character_pool_1';

function actual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${'f'.repeat(64)}`,
    closureStatus: 'complete',
    core: {
      kind: 'core',
      id: 'daoyuan.core',
      version: '5.2.0',
      entries: [{
        entryId: CORE_ENTRY,
        kind: 'regex',
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: false,
        bindingStatus: 'exact',
        diagnostics: [],
      }],
      entryGroups: [],
      diagnostics: [],
    },
    packages: [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      installationOwnership: 'manual',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      }],
      entries: [{
        entryId: ENTRY_A,
        kind: 'regex',
        enabled: false,
        effectiveEnabled: false,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }, {
        entryId: ENTRY_B,
        kind: 'regex',
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }],
      diagnostics: [],
    }],
    diagnostics: [],
  }) as LocalPreviewActualStateV1;
}

function release(
  packageId: string,
  version: string,
  entries: LocalPreviewExactReleaseV1['entries'],
): LocalPreviewExactReleaseV1 {
  return {
    packageId,
    packageType: 'dlc',
    version,
    artifactSha256: packageId === PACKAGE_ID ? 'b'.repeat(64) : 'c'.repeat(64),
    entries,
  };
}

describe('local preview unified diff', () => {
  it('reports a durable installation ownership change without inventing a version change', () => {
    const baseline = createLocalPreviewProposalStateV1(actual());
    const state = deepFreezeLocalPreviewValue({
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        installationOwnership: 'automatic' as const,
      })),
    }) as typeof baseline;

    const diff = createLocalPreviewDiffV1(state);

    expect(diff.nodes.find(({ id }) => id === PACKAGE_ID)).toMatchObject({
      change: 'unchanged',
      beforeInstallationOwnership: 'manual',
      afterInstallationOwnership: 'automatic',
      installationOwnershipChanged: true,
    });
    expect(diff.summary).toMatchObject({
      versionChangedNodes: 0,
      installationOwnershipChangedNodes: 1,
    });
  });

  it('represents version migration and solver additions in one sorted graph projection', async () => {
    const target = release(PACKAGE_ID, '2.0.0', [
      { entryId: ENTRY_A, kind: 'regex', defaultEnabled: true },
      { entryId: ENTRY_C, kind: 'regex', defaultEnabled: false },
    ]);
    const dependency = release(DEPENDENCY_ID, '1.0.0', [
      { entryId: ENTRY_B, kind: 'worldbook', defaultEnabled: true },
    ]);
    const state = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'diff-version',
        action: { kind: 'select-exact-release', release: target },
        resolver: {
          resolve: async () => ({
            status: 'resolved',
            packages: [target, dependency].map(({ entries: _entries, ...selection }) => (
              selection
            )),
            diagnosticCodes: [],
          }),
        },
        releaseDefaults: {
          hydrate: async () => ({
            status: 'complete',
            releases: [target, dependency],
            coreDefaults: [],
          }),
        },
      },
    );
    const diff = createLocalPreviewDiffV1(state);

    expect(diff.nodes.map(({ kind, id }) => `${kind}:${id}`)).toEqual([
      'core:daoyuan.core',
      `package:${DEPENDENCY_ID}`,
      `package:${PACKAGE_ID}`,
    ]);
    expect(diff.nodes.find(({ id }) => id === DEPENDENCY_ID)).toMatchObject({
      change: 'added',
      provenance: 'solver',
    });
    expect(diff.nodes.find(({ id }) => id === PACKAGE_ID)).toMatchObject({
      change: 'version-changed',
      beforeVersion: '1.0.0',
      afterVersion: '2.0.0',
      hardPinned: true,
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, change: 'unchanged' }),
        expect.objectContaining({ entryId: ENTRY_B, change: 'removed' }),
        expect.objectContaining({ entryId: ENTRY_C, change: 'added' }),
      ],
    });
    expect(diff.summary).toEqual({
      addedNodes: 1,
      removedNodes: 0,
      versionChangedNodes: 1,
      runtimeStatusChangedNodes: 1,
      installationOwnershipChangedNodes: 0,
      changedEntries: 3,
    });
  });

  it('shows a failed direct removal without displaying a partial solver closure', async () => {
    const state = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'diff-remove',
        action: { kind: 'remove-package', packageId: PACKAGE_ID },
        resolver: {
          resolve: async () => ({
            status: 'unsatisfiable',
            packages: [],
            diagnosticCodes: ['HARD_EXCLUSION_REQUIRED'],
            reasons: [{
              schemaVersion: 1,
              kind: 'no-versions',
              nodeId: PACKAGE_ID,
              allowedVersions: [],
            }],
          }),
        },
        releaseDefaults: {
          hydrate: async () => ({ status: 'complete', releases: [], coreDefaults: [] }),
        },
      },
    );
    const node = createLocalPreviewDiffV1(state).nodes.find(({ id }) => id === PACKAGE_ID);

    expect(node).toMatchObject({
      change: 'removed',
      hardExcluded: true,
      beforeVersion: '1.0.0',
      afterVersion: null,
    });
  });

  describe('in-place replacements', () => {
    function replacementChanges(
      actual: LocalPreviewReplacementAnalysis | null,
      proposed: LocalPreviewReplacementAnalysis | null,
    ) {
      return { comparisons: compareLocalPreviewReplacements(actual, proposed), restores: new Set<string>() };
    }

    function analysis(
      targets: ReadonlyArray<Readonly<{ packageId: string; entryId: string; expected: unknown; status?: string }>>,
    ): LocalPreviewReplacementAnalysis {
      return {
        targets: targets.map(({ packageId, entryId, expected, status }) => ({
          target: { packageId, entryId },
          kind: 'regex',
          ownerVersion: '1.0.0',
          declarations: [],
          status: status ?? 'merged',
          expected,
          changes: [],
        })),
        issues: [],
      } as unknown as LocalPreviewReplacementAnalysis;
    }

    it('marks a built-in entry whose expected content changes, keeping its switch and owner', () => {
      const state = createLocalPreviewProposalStateV1(actual());
      const diff = createLocalPreviewDiffV1(state, replacementChanges(
        null,
        analysis([{ packageId: 'daoyuan.core', entryId: CORE_ENTRY, expected: { findRegex: 'patched' } }]),
      ));

      expect(diff.nodes.find(({ kind }) => kind === 'core')).toMatchObject({
        change: 'unchanged',
        entries: [{ entryId: CORE_ENTRY, change: 'content-changed', beforeEnabled: true, afterEnabled: true }],
      });
      expect(diff.summary.changedEntries).toBe(1);
    });

    it('marks a package entry that loses its last patch and ignores identical expected content', () => {
      const state = createLocalPreviewProposalStateV1(actual());
      const patched = analysis([
        { packageId: PACKAGE_ID, entryId: ENTRY_A, expected: { a: 1, b: 2 } },
        { packageId: 'daoyuan.core', entryId: CORE_ENTRY, expected: { findRegex: 'patched' } },
      ]);
      const diff = createLocalPreviewDiffV1(state, replacementChanges(
        patched,
        // Same content in another member order is no change; ENTRY_A is restored.
        analysis([{ packageId: 'daoyuan.core', entryId: CORE_ENTRY, expected: { findRegex: 'patched' } }]),
      ));

      expect(diff.nodes.find(({ id }) => id === PACKAGE_ID)?.entries).toEqual([
        expect.objectContaining({ entryId: ENTRY_A, change: 'content-changed' }),
        expect.objectContaining({ entryId: ENTRY_B, change: 'unchanged' }),
      ]);
      expect(diff.nodes.find(({ kind }) => kind === 'core')?.entries).toEqual([
        expect.objectContaining({ entryId: CORE_ENTRY, change: 'unchanged' }),
      ]);
      expect(createLocalPreviewDiffV1(state, replacementChanges(
        analysis([{ packageId: PACKAGE_ID, entryId: ENTRY_A, expected: { a: 1, b: 2 } }]),
        analysis([{ packageId: PACKAGE_ID, entryId: ENTRY_A, expected: { b: 2, a: 1 } }]),
      )).summary.changedEntries).toBe(0);
    });

    it('treats a target that cannot be merged as changed content', () => {
      const state = createLocalPreviewProposalStateV1(actual());
      const diff = createLocalPreviewDiffV1(state, replacementChanges(
        analysis([{ packageId: 'daoyuan.core', entryId: CORE_ENTRY, expected: { findRegex: 'patched' } }]),
        analysis([{ packageId: 'daoyuan.core', entryId: CORE_ENTRY, expected: null, status: 'conflict' }]),
      ));
      expect(diff.nodes.find(({ kind }) => kind === 'core')?.entries[0]).toMatchObject({ change: 'content-changed' });
    });
  });
});
