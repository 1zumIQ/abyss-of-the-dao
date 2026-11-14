import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { workshopTavernCapturedInstallationSummarySchemaV1 } from '@daoyuan/domain/tavern';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { encodeRegistryCanonicalJson } from '@daoyuan/domain/registry/snapshot';
import {
  decodeReleaseDocumentWire,
  releaseDocumentWireSchemaV2,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from './installed-package-recognition';
import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  type LocalSnapshotV1,
} from './local-snapshot';
import type { HydratedReleaseDocumentClosureV1 } from './release-document-closure';
import {
  createLocalPreviewActualStateV1,
  localPreviewRuntimeStatusV1,
} from './actual-state';
import {
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  hydrateLocalPreviewActualStateV1,
  undoLocalPreviewProposalActionV1,
} from './proposal';
import { evaluateLocalPreviewVerdictV1 } from './verdict';

/** Hydrated closures hold normalized current documents. */
function hydratedDocument(wire: unknown): ReleaseDocument {
  return decodeReleaseDocumentWire(wire);
}

const PACKAGE_ID = 'dlc:daoyuan.preview_fixture';
const DEPENDENCY_PACKAGE_ID = 'dlc:daoyuan.preview_dependency';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const HASH = 'a'.repeat(64);
const COMPLETE_COVERAGE = Object.freeze({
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
});
function snapshot(): LocalSnapshotV1 {
  return Object.freeze({
    format: 'sillytavern-character-card-json',
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    environment: Object.freeze({
      runtime: null,
      extensions: [],
      regexExecution: null,
      scriptExecution: null,
    }),
    externalRegexes: Object.freeze([]),
    raw: Object.freeze({ data: Object.freeze({}) }),
    projection: Object.freeze({
      cardName: 'Fixture card',
      worldbooks: Object.freeze([Object.freeze({
        kind: 'worldbook',
        sourceIndex: 0,
        locator: Object.freeze({ sourceId: 1, sourceName: 'private' }),
        enabled: false,
        diagnostics: Object.freeze([]),
      })]),
      regexes: Object.freeze([Object.freeze({
        kind: 'regex',
        sourceIndex: 0,
        locator: Object.freeze({ sourceId: 'private', sourceName: 'private' }),
        enabled: true,
        effectiveEnabled: null,
        diagnostics: Object.freeze([]),
      })]),
      scripts: Object.freeze([]),
    }),
    resourceUsage: Object.freeze({
      utf8Bytes: 1,
      nodes: 1,
      maxDepth: 1,
      maxStringUtf8Bytes: 1,
      worldbookEntries: 1,
      regexEntries: 1,
      localEntries: 2,
    }),
  }) as unknown as LocalSnapshotV1;
}

function tavernSnapshot(
  componentSelection: NonNullable<
    NonNullable<LocalSnapshotV1['tavern']>['componentSelection']
  > | null,
): LocalSnapshotV1 {
  return Object.freeze({
    ...snapshot(),
    format: 'workshop-tavern-snapshot' as const,
    coverage: COMPLETE_COVERAGE,
    environment: Object.freeze({
      runtime: Object.freeze({
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      }),
      extensions: Object.freeze([]),
      regexExecution: Object.freeze({
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      }),
      scriptExecution: null,
    }),
    projection: Object.freeze({
      ...snapshot().projection,
      regexes: Object.freeze(snapshot().projection.regexes.map((entry) => (
        Object.freeze({ ...entry, effectiveEnabled: entry.enabled })
      ))),
    }),
    tavern: Object.freeze({
      snapshotId: 'snapshot_0123456789',
      installation: null,
      componentSelection,
      diagnostics: Object.freeze([]),
      worldbookSources: Object.freeze([]),
      regexSources: Object.freeze([]),
      scriptSources: Object.freeze([]),
      unusableItems: Object.freeze([]),
    }),
  }) as LocalSnapshotV1;
}

function exactBinding(): LocalCardManifestBindingV1 {
  return Object.freeze({
    status: 'exact',
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${'b'.repeat(64)}`,
    matchedNameKind: 'formal',
    manifest: Object.freeze({
      coreVersion: '5.2.0',
      source: Object.freeze({
        catalogVersion: 'v52',
        formalName: 'Fixture card',
        aliases: Object.freeze([]),
        contentHash: `sha256:${'c'.repeat(64)}`,
      }),
      components: Object.freeze([
        Object.freeze({
          id: 'daoyuan.optional',
          displayName: 'Optional',
          description: '',
          required: false,
          memberEntryIds: Object.freeze(['daoyuan.regex.optional']),
          dependencies: Object.freeze({}),
          conflicts: Object.freeze({}),
        }),
        Object.freeze({
          id: 'daoyuan.core',
          displayName: 'Core',
          description: '',
          required: true,
          memberEntryIds: Object.freeze(['daoyuan.worldbook.core']),
          dependencies: Object.freeze({}),
          conflicts: Object.freeze({}),
        }),
      ]),
      entries: Object.freeze([
        Object.freeze({
          entryId: 'daoyuan.worldbook.core',
          kind: 'worldbook',
          defaultEnabled: true,
          sourceBinding: Object.freeze({
            sourceType: 'worldbook',
            sourceId: 1,
            sourceName: 'Core',
            contentHash: `sha256:${'d'.repeat(64)}`,
          }),
        }),
        Object.freeze({
          entryId: 'daoyuan.regex.optional',
          kind: 'regex',
          defaultEnabled: false,
          sourceBinding: Object.freeze({
            sourceType: 'regex',
            sourceId: '01890d57-02d8-4cc1-98a1-123456789abc',
            sourceName: 'Optional',
            contentHash: `sha256:${'e'.repeat(64)}`,
          }),
        }),
      ]),
    }),
    entries: Object.freeze([
      Object.freeze({
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        status: 'modified',
        sourceIndex: 0,
        enabled: false,
        diagnostics: Object.freeze([Object.freeze({
          code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
        })]),
      }),
      Object.freeze({
        entryId: 'daoyuan.regex.optional',
        kind: 'regex',
        status: 'exact',
        sourceIndex: 0,
        enabled: true,
        diagnostics: Object.freeze([]),
      }),
    ]),
    regexImplementationGroups: Object.freeze([]),
    diagnostics: Object.freeze([]),
  }) as unknown as LocalCardManifestBindingV1;
}

function recognition(): InstalledPackageRecognitionV1 {
  return Object.freeze({
    markerCount: 1,
    releases: Object.freeze([Object.freeze({
      packageId: PACKAGE_ID,
      version: '1.0.0',
      artifactSha256Prefix: HASH.slice(0, 16),
      artifactSha256: HASH,
      status: 'available',
      analysisMode: 'full',
      entryVerification: 'release-document-required',
      entries: Object.freeze([Object.freeze({
        entryId: ENTRY_ID,
        sources: Object.freeze([Object.freeze({ kind: 'regex', sourceIndex: 0 })]),
      })]),
      diagnostics: Object.freeze([]),
    })]),
  });
}

function closure(): HydratedReleaseDocumentClosureV1 {
  return Object.freeze({
    status: 'complete',
    registryIndexIdentity: Object.freeze({ sha256: HASH, byteLength: 1 }),
    releases: Object.freeze([Object.freeze({
      packageId: PACKAGE_ID,
      version: '1.0.0',
      availability: 'available',
      document: Object.freeze({
        entries: Object.freeze({
          [ENTRY_ID]: Object.freeze({
            type: 'regex',
            defaultEnabled: false,
            content: Object.freeze({}),
          }),
        }),
      }),
    })]),
    withdrawn: Object.freeze([]),
    usage: Object.freeze({ releases: 1, releaseDocumentBytes: 1, entries: 1 }),
  }) as unknown as HydratedReleaseDocumentClosureV1;
}

describe('local preview actual state', () => {
  it.each(['worldbook', 'character', 'regex'] as const)(
    'proposes an editable signed default for a missing Tavern %s while actual stays unknown',
    (kind) => {
      const baseline = tavernSnapshot(null);
      const retainedId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
      const retainedRegexId = '123e4567-e89b-42d3-a456-426614174098';
      const missingRegexId = '123e4567-e89b-42d3-a456-426614174099';
      const defaultEnabled = kind !== 'regex';
      const regexContent = {
        id: retainedRegexId, scriptName: 'Retained Regex', disabled: true,
        runOnEdit: false, findRegex: 'RECOVERY', trimStrings: [],
        replaceString: 'Signed Regex body', placement: [1], substituteRegex: 0,
        minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
      };
      const document = releaseDocumentWireSchemaV2.parse({
        schemaVersion: 2,
        package: {
          type: 'dlc', id: PACKAGE_ID, name: 'daoyuan.preview_fixture',
          version: '1.0.0', displayName: 'Recovery package',
        },
        summary: 'Missing ordinary entry recovery', tags: [],
        artifact: { sha256: HASH, byteLength: 1_024, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
        dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {},
        entries: {
          [ENTRY_ID]: kind === 'regex'
            ? { type: kind, defaultEnabled, content: { ...regexContent, id: missingRegexId } }
            : {
                type: kind, defaultEnabled,
                content: { displayName: 'Missing entity', worldbook: createDymodTestWorldbook(), images: [] },
              },
          [retainedId]: { type: 'regex', defaultEnabled: false, content: regexContent },
        },
        ordering: {
          worldbookOrder: kind === 'regex' ? [] : [ENTRY_ID],
          regexOrder: kind === 'regex' ? [ENTRY_ID, retainedId] : [retainedId],
          styleOrder: [], openingPresetOrder: [],
        },
        openingPresets: {}, readme: null, styles: {}, assets: {},
      });
      const encoded = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV2, document);
      const inputSnapshot: LocalSnapshotV1 = {
        ...baseline,
        projection: {
          ...baseline.projection,
          regexes: baseline.projection.regexes.map((entry) => ({
            ...entry, locator: { sourceId: retainedRegexId, sourceName: 'Retained Regex' },
          })),
        },
        tavern: {
          ...baseline.tavern!,
          diagnostics: [{ code: 'installation-recovery-required' as const }],
          installation: workshopTavernCapturedInstallationSummarySchemaV1.parse({
            installationId: '123e4567-e89b-42d3-a456-426614174000',
            revision: 1,
            registry: { trustDomain: 'preview' as const, generation: '1', indexSha256: HASH },
            planHash: HASH,
            packages: [{
              packageId: PACKAGE_ID,
              displayName: 'Recovery package',
              installationOwnership: 'automatic' as const,
              version: '1.0.0',
              artifactSha256: HASH,
              releaseDocumentSha256: createHash('sha256').update(encoded.bytes).digest('hex'),
              entries: [
                kind === 'regex'
                  ? { entryId: ENTRY_ID, kind, regexId: missingRegexId }
                  : { entryId: ENTRY_ID, kind, displayName: 'Missing entity', images: [] },
                { entryId: retainedId, kind: 'regex', regexId: retainedRegexId },
              ],
            }],
          }),
        },
      };
      const retainedRecognition = {
        ...recognition(),
        releases: recognition().releases.map((release) => ({
          ...release,
          entries: release.entries.map((entry) => ({ ...entry, entryId: retainedId })),
        })),
      };
      const inputClosure: HydratedReleaseDocumentClosureV1 = {
        status: 'complete',
        registryIndexIdentity: { sha256: HASH, byteLength: 1 },
        releases: [{
          packageId: PACKAGE_ID, version: '1.0.0', availability: 'available',
          document: hydratedDocument(document), canonicalByteLength: encoded.byteLength, canonicalBytes: encoded.bytes,
        }],
        withdrawn: [],
        usage: { releases: 1, releaseDocumentBytes: encoded.bytes.byteLength, entries: 2 },
      };
      const input = { snapshot: inputSnapshot, binding: exactBinding(), recognition: retainedRecognition };
      const actual = createLocalPreviewActualStateV1({ ...input, closure: inputClosure });
      const proposed = createLocalPreviewProposalStateV1(actual);
      expect(actual.packages[0]?.entries[0]).toMatchObject({ enabled: null, defaultEnabled });
      expect(proposed.packages[0]).toMatchObject({
        installationOwnership: 'automatic',
        entries: [{ entryId: ENTRY_ID, enabled: defaultEnabled, editable: true, source: 'release-default' },
          { entryId: retainedId, enabled: true, defaultEnabled: false, source: 'actual' }],
      });
      const provisional = createLocalPreviewProposalStateV1(
        createLocalPreviewActualStateV1({ ...input, closure: null }),
      );
      expect(hydrateLocalPreviewActualStateV1(provisional, actual).packages).toEqual(proposed.packages);
      const changed = applyLocalPreviewDirectSwitchActionV1(proposed, {
        actionId: 'change-recovered-entry',
        action: {
          kind: 'set-entry-enabled', owner: { kind: 'package', id: PACKAGE_ID },
          entryId: ENTRY_ID, enabled: !defaultEnabled,
        },
      });
      expect(changed.packages[0]?.entries[0]?.enabled).toBe(!defaultEnabled);
      expect(undoLocalPreviewProposalActionV1(changed).packages).toEqual(proposed.packages);
      const reset = applyLocalPreviewDirectSwitchActionV1(changed, {
        actionId: 'reset-recovered-entry',
        action: {
          kind: 'reset-entry-switch-default', owner: { kind: 'package', id: PACKAGE_ID }, entryId: ENTRY_ID,
        },
      });
      expect(reset.packages).toEqual(proposed.packages);
      expect(undoLocalPreviewProposalActionV1(reset).packages).toEqual(changed.packages);
      expect(proposed.undoStack).toEqual([]);
      const contradictory = createLocalPreviewActualStateV1({
        ...input,
        closure: inputClosure,
        recognition: {
          ...retainedRecognition,
          releases: retainedRecognition.releases.map((release) => ({
            ...release,
            diagnostics: [{ code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION', effect: 'blocking' }],
          })),
        },
      });
      expect(contradictory.packages[0]?.diagnostics).toContainEqual({
        code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION', effect: 'blocking',
      });
      expect(createLocalPreviewProposalStateV1(contradictory).packages[0]?.entries[0])
        .toMatchObject({ enabled: null, editable: false, source: 'actual' });
    },
  );

  it('restores package order and installation ownership from the durable ledger', () => {
    const baseline = tavernSnapshot(null);
    if (baseline.tavern === null) throw new TypeError('Expected Tavern snapshot');
    const packageLedger = (packageId: string, installationOwnership: 'manual' | 'automatic') => ({
      packageId,
      displayName: packageId,
      installationOwnership,
      version: '1.0.0',
      artifactSha256: HASH,
      releaseDocumentSha256: HASH,
      entries: [],
    });
    const inputSnapshot = Object.freeze({
      ...baseline,
      tavern: Object.freeze({
        ...baseline.tavern,
        installation: Object.freeze({
          installationId: '123e4567-e89b-42d3-a456-426614174000',
          revision: 1,
          registry: Object.freeze({
            trustDomain: 'preview' as const,
            generation: '1',
            indexSha256: HASH,
          }),
          planHash: HASH,
          packages: Object.freeze([
            packageLedger(DEPENDENCY_PACKAGE_ID, 'automatic'),
            packageLedger(PACKAGE_ID, 'manual'),
          ]),
        }),
      }),
    }) as unknown as LocalSnapshotV1;
    const packageRecognition = (packageId: string) => Object.freeze({
      packageId,
      version: '1.0.0',
      artifactSha256Prefix: HASH.slice(0, 16),
      artifactSha256: HASH,
      status: 'available' as const,
      analysisMode: 'full' as const,
      entryVerification: 'release-document-required' as const,
      entries: Object.freeze([]),
      diagnostics: Object.freeze([]),
    });
    const actual = createLocalPreviewActualStateV1({
      snapshot: inputSnapshot,
      binding: exactBinding(),
      recognition: Object.freeze({
        markerCount: 2,
        releases: Object.freeze([
          packageRecognition(PACKAGE_ID),
          packageRecognition(DEPENDENCY_PACKAGE_ID),
        ]),
      }),
      closure: null,
    });

    expect(actual.packages.map(({ id, installationOwnership }) => ({
      id,
      installationOwnership,
    }))).toEqual([{
      id: DEPENDENCY_PACKAGE_ID,
      installationOwnership: 'automatic',
    }, {
      id: PACKAGE_ID,
      installationOwnership: 'manual',
    }]);
  });

  it('names each ledger package by its ID namespace and shows an ID without one as a MOD', () => {
    const baseline = tavernSnapshot(null);
    if (baseline.tavern === null) throw new TypeError('Expected Tavern snapshot');
    const modPackageId = `mod:pub_v1_${'a'.repeat(32)}.preview_fixture`;
    const hostPackageId = 'preview_fixture';
    const inputSnapshot = Object.freeze({
      ...baseline,
      tavern: Object.freeze({
        ...baseline.tavern,
        installation: Object.freeze({
          installationId: '123e4567-e89b-42d3-a456-426614174000',
          revision: 1,
          registry: Object.freeze({
            trustDomain: 'preview' as const,
            generation: '1',
            indexSha256: HASH,
          }),
          planHash: HASH,
          packages: Object.freeze([PACKAGE_ID, modPackageId, hostPackageId].map((packageId) => ({
            packageId,
            displayName: packageId,
            installationOwnership: 'manual' as const,
            version: '1.0.0',
            artifactSha256: HASH,
            releaseDocumentSha256: HASH,
            entries: [],
          }))),
        }),
      }),
    }) as unknown as LocalSnapshotV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: inputSnapshot,
      binding: exactBinding(),
      recognition: Object.freeze({ markerCount: 0, releases: Object.freeze([]) }),
      closure: null,
    });

    expect(actual.packages.map(({ id, packageType }) => ({ id, packageType }))).toEqual([
      { id: PACKAGE_ID, packageType: 'dlc' },
      { id: modPackageId, packageType: 'mod' },
      { id: hostPackageId, packageType: 'mod' },
    ]);
  });

  it('uses the ledger as the logical baseline for a recoverable split release', () => {
    const baseline = tavernSnapshot(null);
    if (baseline.tavern === null) throw new TypeError('Expected Tavern snapshot');
    const inputSnapshot = {
      ...baseline,
      tavern: {
        ...baseline.tavern,
        diagnostics: [{ code: 'installation-recovery-required' as const }],
        installation: {
          installationId: '123e4567-e89b-42d3-a456-426614174000',
          revision: 1,
          registry: {
            trustDomain: 'preview' as const,
            generation: '1',
            indexSha256: HASH,
          },
          planHash: HASH,
          packages: [{
            packageId: PACKAGE_ID,
            displayName: 'Recovery package',
            installationOwnership: 'automatic' as const,
            version: '1.0.0',
            artifactSha256: HASH,
            releaseDocumentSha256: HASH,
            entries: [{
              entryId: ENTRY_ID,
              kind: 'regex' as const,
              regexId: '123e4567-e89b-42d3-a456-426614174099',
            }],
          }],
        },
      },
    } as unknown as LocalSnapshotV1;
    const recognition = {
      markerCount: 1,
      releases: [{
        packageId: PACKAGE_ID,
        version: '2.0.0',
        artifactSha256Prefix: 'b'.repeat(16),
        artifactSha256: 'b'.repeat(64),
        status: 'available' as const,
        analysisMode: 'full' as const,
        entryVerification: 'release-document-required' as const,
        entries: [{
          entryId: ENTRY_ID,
          sources: [{ kind: 'regex' as const, sourceIndex: 0 }],
        }],
        diagnostics: [],
      }],
    };

    const actual = createLocalPreviewActualStateV1({
      snapshot: inputSnapshot,
      binding: exactBinding(),
      recognition,
      closure: closure(),
    });

    expect(actual.packages).toHaveLength(1);
    expect(actual.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      installationOwnership: 'automatic',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: HASH,
        availability: 'available',
      },
    });
    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED',
      effect: 'warning',
    });
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
    }));
  });

  it('blocks withdrawn removal when a recoverable split release has a sibling marker', () => {
    const baseline = tavernSnapshot(null);
    if (baseline.tavern === null) throw new TypeError('Expected Tavern snapshot');
    const currentRegexId = '123e4567-e89b-42d3-a456-426614174091';
    const siblingRegexId = '123e4567-e89b-42d3-a456-426614174092';
    const siblingEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
    const siblingHash = 'b'.repeat(64);
    const inputSnapshot = Object.freeze({
      ...baseline,
      projection: Object.freeze({
        ...baseline.projection,
        regexes: Object.freeze([
          Object.freeze({
            ...baseline.projection.regexes[0]!,
            sourceIndex: 0,
            locator: Object.freeze({
              sourceId: currentRegexId,
              sourceName: 'Current release Regex',
            }),
          }),
          Object.freeze({
            ...baseline.projection.regexes[0]!,
            sourceIndex: 1,
            locator: Object.freeze({
              sourceId: siblingRegexId,
              sourceName: 'Partial downgrade Regex',
            }),
          }),
        ]),
      }),
      tavern: Object.freeze({
        ...baseline.tavern,
        diagnostics: Object.freeze([
          Object.freeze({ code: 'installation-recovery-required' as const }),
        ]),
        installation: Object.freeze({
          installationId: '123e4567-e89b-42d3-a456-426614174000',
          revision: 1,
          registry: Object.freeze({
            trustDomain: 'preview' as const,
            generation: '1',
            indexSha256: HASH,
          }),
          planHash: HASH,
          packages: Object.freeze([Object.freeze({
            packageId: PACKAGE_ID,
            displayName: 'Withdrawn package',
            installationOwnership: 'manual' as const,
            version: '2.0.0',
            artifactSha256: HASH,
            releaseDocumentSha256: HASH,
            entries: Object.freeze([Object.freeze({
              entryId: ENTRY_ID,
              kind: 'regex' as const,
              regexId: currentRegexId,
            })]),
          })]),
        }),
      }),
    }) as LocalSnapshotV1;
    const packageRecognition: InstalledPackageRecognitionV1 = Object.freeze({
      markerCount: 2,
      releases: Object.freeze([
        Object.freeze({
          packageId: PACKAGE_ID,
          version: '1.0.0',
          artifactSha256Prefix: siblingHash.slice(0, 16),
          artifactSha256: siblingHash,
          status: 'withdrawn' as const,
          analysisMode: 'history-diagnostic-only' as const,
          entryVerification: 'unverified-withdrawn' as const,
          entries: Object.freeze([Object.freeze({
            entryId: siblingEntryId,
            sources: Object.freeze([Object.freeze({
              kind: 'regex' as const,
              sourceIndex: 1,
            })]),
          })]),
          diagnostics: Object.freeze([]),
        }),
        Object.freeze({
          packageId: PACKAGE_ID,
          version: '2.0.0',
          artifactSha256Prefix: HASH.slice(0, 16),
          artifactSha256: HASH,
          status: 'withdrawn' as const,
          analysisMode: 'history-diagnostic-only' as const,
          entryVerification: 'unverified-withdrawn' as const,
          entries: Object.freeze([Object.freeze({
            entryId: ENTRY_ID,
            sources: Object.freeze([Object.freeze({
              kind: 'regex' as const,
              sourceIndex: 0,
            })]),
          })]),
          diagnostics: Object.freeze([]),
        }),
      ]),
    });
    const withdrawnClosure: HydratedReleaseDocumentClosureV1 = Object.freeze({
      status: 'unverified-withdrawn',
      registryIndexIdentity: Object.freeze({ sha256: HASH, byteLength: 1 }),
      releases: Object.freeze([]),
      withdrawn: Object.freeze([Object.freeze({
        packageId: PACKAGE_ID,
        version: '2.0.0',
        verification: 'unverified-withdrawn',
      })]),
      usage: Object.freeze({ releases: 1, releaseDocumentBytes: 0, entries: 0 }),
    });

    const actual = createLocalPreviewActualStateV1({
      snapshot: inputSnapshot,
      binding: exactBinding(),
      recognition: packageRecognition,
      closure: withdrawnClosure,
    });

    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_INSTALLATION_DRIFT',
      effect: 'blocking',
    });
  });

  it.each(['b', '9'])('recognizes native activation independently of saved manifest hash (%s)', (hash) => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection',
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        planHash: 'a'.repeat(64),
        coreVersion: '5.2.0',
        cardManifestHash: `sha256:${hash.repeat(64)}`,
        selectedComponentIds: [],
      }),
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.regexExecution).toEqual({
      extensionEnabled: true,
      characterAllowed: true,
      activePreset: null,
    });
    expect(actual.components.map(({ id }) => id)).toEqual(['daoyuan.core', 'daoyuan.optional']);
    expect(actual.availableComponents.find(({ id }) => id === 'daoyuan.optional'))
      .toMatchObject({ addressable: true });
  });

  it.each(['retired', 'required', 'empty'] as const)('normalizes a saved %s component choice after a catalog update', (change) => {
    const binding = structuredClone(exactBinding());
    if (binding.status !== 'exact') throw new Error('Expected exact binding');
    const manifest = {
      ...binding.manifest,
      components: binding.manifest.components.map((component) => component.id !== 'daoyuan.optional'
        ? component : { ...component,
          id: change === 'retired' ? 'daoyuan.reclassified' : component.id,
          required: change === 'required',
          memberEntryIds: change === 'empty' ? [] : component.memberEntryIds,
        }),
    };
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection', installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1, planHash: 'a'.repeat(64), coreVersion: binding.coreVersion,
        cardManifestHash: `sha256:${'9'.repeat(64)}`,
        selectedComponentIds: ['daoyuan.optional', 'daoyuan.deleted'],
      }),
      binding: { ...binding, manifest }, recognition: recognition(), closure: closure(),
    });
    expect(actual.components.map(({ id }) => id)).toEqual([
      'daoyuan.core', change === 'retired' ? 'daoyuan.reclassified' : 'daoyuan.optional',
    ]);
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({ effect: 'blocking' }));
    if (change === 'required') expect(actual.components[1]).toMatchObject({ required: true });
  });

  it.each([
    ['5.2.0', ['daoyuan.core', 'daoyuan.optional']],
    ['5.1.0', ['daoyuan.core']],
  ])('retains an all-off saved choice only on the same core (%s)', (coreVersion, selectedIds) => {
    const baseline = exactBinding();
    const binding = {
      ...baseline,
      entries: baseline.entries.map((entry) => entry.entryId === 'daoyuan.regex.optional'
        ? { ...entry, enabled: false }
        : entry),
    } as LocalCardManifestBindingV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection',
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        planHash: 'a'.repeat(64),
        coreVersion,
        cardManifestHash: `sha256:${'b'.repeat(64)}`,
        selectedComponentIds: ['daoyuan.optional'],
      }),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.components.map(({ id }) => id)).toEqual(selectedIds);
  });

  it.each(['ambiguous', 'invalid-switch'] as const)('does not treat a partial component with %s evidence as missing catalog content', (condition) => {
    const baseline = exactBinding();
    if (baseline.status !== 'exact') throw new Error('Expected exact binding');
    const binding: LocalCardManifestBindingV1 = {
      ...baseline,
      manifest: { ...baseline.manifest, components: baseline.manifest.components.map((component) => ({
        ...component,
        memberEntryIds: component.required ? [] : ['daoyuan.worldbook.core', 'daoyuan.regex.optional'],
      })) },
      entries: baseline.entries.map((entry) => {
        if (entry.entryId !== 'daoyuan.regex.optional') return entry;
        return condition === 'ambiguous'
          ? { ...entry, status: 'ambiguous' as const, sourceIndex: null, enabled: null }
          : { ...entry, status: 'exact' as const, sourceIndex: 0, enabled: null };
      }),
    };
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection', installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1, planHash: 'a'.repeat(64), coreVersion: binding.coreVersion,
        cardManifestHash: `sha256:${'9'.repeat(64)}`, selectedComponentIds: ['daoyuan.optional'],
      }),
      binding, recognition: recognition(), closure: closure(),
    });
    expect(actual.components.find(({ id }) => id === 'daoyuan.optional')).toBeDefined();
    expect(actual.diagnostics).toContainEqual({ code: 'CARD_COMPONENT_SELECTED_UNAVAILABLE', effect: 'blocking' });
  });

  it('drops an unavailable saved optional choice without blocking other components', () => {
    const baseline = exactBinding();
    const binding = {
      ...baseline,
      entries: baseline.entries.map((entry) => entry.entryId === 'daoyuan.regex.optional'
        ? {
            ...entry,
            status: 'unmatched' as const,
            sourceIndex: null,
            enabled: null,
            diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' as const }],
          }
        : entry),
    } as LocalCardManifestBindingV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection',
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        planHash: 'a'.repeat(64),
        coreVersion: '5.2.0',
        cardManifestHash: `sha256:${'b'.repeat(64)}`,
        selectedComponentIds: ['daoyuan.optional'],
      }),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.components.map(({ id }) => id)).toEqual(['daoyuan.core']);
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({ effect: 'blocking' }));
    expect(actual.availableComponents.find(({ id }) => id === 'daoyuan.optional')?.entries[0]?.diagnostics)
      .toContainEqual(expect.objectContaining({ code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' }));
  });

  it('rebuilds choices after a core upgrade while preserving mixed entry switches', () => {
    const binding = structuredClone(exactBinding());
    if (binding.status !== 'exact') throw new Error('Expected exact binding');
    const manifest = {
      ...binding.manifest,
      components: binding.manifest.components.map((component) => ({
        ...component,
        memberEntryIds: component.required ? [] : ['daoyuan.worldbook.core', 'daoyuan.regex.optional'],
      })),
    };
    const inputSnapshot = tavernSnapshot({
      kind: 'component-selection',
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      revision: 9,
      planHash: 'a'.repeat(64),
      coreVersion: '5.1.0',
      cardManifestHash: `sha256:${'9'.repeat(64)}`,
      selectedComponentIds: ['daoyuan.removed'],
    });
    const actual = createLocalPreviewActualStateV1({
      snapshot: {
        ...inputSnapshot,
        environment: {
          ...inputSnapshot.environment,
          regexExecution: { extensionEnabled: false, characterAllowed: true, activePreset: null },
        },
        projection: {
          ...inputSnapshot.projection,
          regexes: inputSnapshot.projection.regexes.map((entry) => ({ ...entry, effectiveEnabled: false })),
        },
      },
      binding: { ...binding, manifest },
      recognition: recognition(),
      closure: closure(),
    });

    const proposal = createLocalPreviewProposalStateV1(actual);
    expect(proposal.components.find(({ id }) => id === 'daoyuan.optional')?.entries)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ entryId: 'daoyuan.worldbook.core', enabled: false }),
        expect.objectContaining({ entryId: 'daoyuan.regex.optional', enabled: true, effectiveEnabled: false }),
      ]));
    expect(actual.diagnostics).toContainEqual({
      code: 'CARD_COMPONENT_SELECTION_RESET',
      effect: 'warning',
    });
  });

  it.each(['b', '9'])('keeps same-card selections and live switches when entries change owners (hash=%s)', (hash) => {
    const binding = structuredClone(exactBinding());
    if (binding.status !== 'exact') throw new Error('Expected exact binding');
    // The optional Regex moves into a new owner. Its old owner stays selected
    // even though its remaining Worldbook member is locally off.
    const oldOwner = binding.manifest.components.find(({ id }) => id === 'daoyuan.optional')!;
    const movedOwnerId = 'daoyuan.regex.core';
    const manifest = {
      ...binding.manifest,
      components: [
        ...binding.manifest.components.map((component) => component.id === oldOwner.id
          ? { ...component, memberEntryIds: ['daoyuan.worldbook.core'] }
          : { ...component, memberEntryIds: [] }),
        { ...oldOwner, id: movedOwnerId },
      ],
    };
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection',
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 9,
        planHash: 'a'.repeat(64),
        coreVersion: binding.coreVersion,
        cardManifestHash: `sha256:${hash.repeat(64)}`,
        selectedComponentIds: ['daoyuan.optional'],
      }),
      binding: { ...binding, manifest },
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.components.map(({ id }) => id)).toContain('daoyuan.optional');
    expect(actual.components.map(({ id }) => id)).toContain(movedOwnerId);
    expect(actual.components.find(({ id }) => id === movedOwnerId)?.entries)
      .toEqual(expect.arrayContaining([expect.objectContaining({
        entryId: 'daoyuan.regex.optional', enabled: true,
      })]));
    expect(actual.components.find(({ id }) => id === 'daoyuan.optional')?.entries)
      .toEqual(expect.arrayContaining([expect.objectContaining({
        entryId: 'daoyuan.worldbook.core', enabled: false,
      })]));
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'CARD_COMPONENT_SELECTION_RESET',
    }));
    const proposal = createLocalPreviewProposalStateV1(actual);
    expect(proposal.components.flatMap(({ entries }) => entries).map(({ entryId, enabled }) => (
      { entryId, enabled }
    ))).toEqual(expect.arrayContaining([
      { entryId: 'daoyuan.worldbook.core', enabled: false },
      { entryId: 'daoyuan.regex.optional', enabled: true },
    ]));
  });

  it('keeps a required zero-member component aggregate empty', () => {
    const baseline = exactBinding();
    if (baseline.status !== 'exact') throw new TypeError('Expected exact binding');
    const binding = Object.freeze({
      ...baseline,
      manifest: Object.freeze({
        ...baseline.manifest,
        components: Object.freeze(baseline.manifest.components.map((component) => (
          component.id === 'daoyuan.core'
            ? Object.freeze({ ...component, memberEntryIds: Object.freeze([]) })
            : component
        ))),
        entries: Object.freeze(baseline.manifest.entries.filter(
          ({ entryId }) => entryId !== 'daoyuan.worldbook.core',
        )),
      }),
      entries: Object.freeze(baseline.entries.filter(
        ({ entryId }) => entryId !== 'daoyuan.worldbook.core',
      )),
    }) as LocalCardManifestBindingV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    const core = actual.components.find(({ id }) => id === 'daoyuan.core');
    expect(core).toMatchObject({ required: true, entries: [] });
    expect(localPreviewRuntimeStatusV1(core?.entries ?? [])).toBe('unknown');
  });

  it('keeps recognized Regex identity separate from runtime participation', () => {
    const baseline = exactBinding();
    if (baseline.status !== 'exact') throw new TypeError('Expected exact fixture binding');
    const sourceComponentId = 'daoyuan.regex.legacy_character_injection';
    const generatedComponentId = 'daoyuan.regex.workshop_character_injection';
    const sourceEntryId = 'daoyuan.regex.character_pool';
    const generatedEntryId = `${sourceEntryId}.workshop`;
    const binding = Object.freeze({
      ...baseline,
      manifest: Object.freeze({
        ...baseline.manifest,
        components: Object.freeze([
          ...baseline.manifest.components,
          Object.freeze({
            id: sourceComponentId,
            displayName: 'Legacy pool',
            description: '',
            required: false,
            memberEntryIds: Object.freeze([sourceEntryId]),
            dependencies: Object.freeze({}),
            conflicts: Object.freeze({}),
          }),
          Object.freeze({
            id: generatedComponentId,
            displayName: 'Workshop pool',
            description: '',
            required: false,
            memberEntryIds: Object.freeze([generatedEntryId]),
            dependencies: Object.freeze({}),
            conflicts: Object.freeze({}),
          }),
        ]),
        entries: Object.freeze([
          ...baseline.manifest.entries,
          Object.freeze({
            entryId: sourceEntryId,
            kind: 'regex',
            provenance: 'source-backed',
            defaultEnabled: false,
            sourceBinding: Object.freeze({
              sourceType: 'regex',
              sourceId: '01890d57-02d8-4cc1-98a1-123456789abc',
              sourceName: 'Pool',
              contentHash: `sha256:${'e'.repeat(64)}`,
            }),
          }),
          Object.freeze({
            entryId: generatedEntryId,
            kind: 'regex',
            provenance: 'build-generated',
            defaultEnabled: false,
            derivedFromEntryId: sourceEntryId,
          }),
        ]),
      }),
      entries: Object.freeze([
        ...baseline.entries,
        Object.freeze({
          entryId: sourceEntryId,
          kind: 'regex',
          status: 'exact',
          sourceIndex: 0,
          enabled: true,
          implementation: Object.freeze({
            sourceComponentId,
            generatedComponentId,
            role: 'source',
            peerEntryId: generatedEntryId,
          }),
          diagnostics: Object.freeze([]),
        }),
      ]),
      regexImplementationGroups: Object.freeze([Object.freeze({
        sourceComponentId,
        generatedComponentId,
        observation: Object.freeze({
          kind: 'reviewed' as const,
          componentId: sourceComponentId,
        }),
        members: Object.freeze([]),
      })]),
    }) as unknown as LocalCardManifestBindingV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding,
      recognition: { markerCount: 0, releases: [] },
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: HASH, byteLength: 1 },
        releases: [],
        withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
    });

    expect(actual.components.find(({ id }) => id === sourceComponentId))
      .toMatchObject({
        implementation: {
          sourceComponentId,
          generatedComponentId,
          role: 'source',
          observation: { kind: 'reviewed', componentId: sourceComponentId },
        },
        entries: [{ enabled: true, bindingStatus: 'exact' }],
      });
    expect(actual.components.find(({ id }) => id === generatedComponentId))
      .toBeUndefined();
    expect(actual.availableComponents.filter(({ implementation }) => implementation != null)
      .map(({ id }) => id))
      .toEqual([sourceComponentId, generatedComponentId]);
    expect(createLocalPreviewProposalStateV1(actual).components
      .filter(({ implementation }) => implementation != null)
      .map(({ id }) => id))
      .toEqual([sourceComponentId]);

    const allDisabled = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: {
        ...binding,
        entries: binding.entries.map((entry) => entry.implementation == null
          ? entry
          : { ...entry, enabled: false }),
      } as LocalCardManifestBindingV1,
      recognition: { markerCount: 0, releases: [] },
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: HASH, byteLength: 1 },
        releases: [],
        withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
    });
    const selectedImplementation = allDisabled.components.filter(
      ({ implementation }) => implementation != null,
    );
    expect(selectedImplementation).toEqual([
      expect.objectContaining({
        id: sourceComponentId,
        entries: [expect.objectContaining({ enabled: false })],
      }),
    ]);
    expect(localPreviewRuntimeStatusV1(selectedImplementation[0]?.entries ?? []))
      .toBe('disabled');

    const custom = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: {
        ...binding,
        entries: binding.entries.map((entry) => (
          entry.implementation == null || entry.sourceIndex == null
          ? entry
          : {
              ...entry,
              status: 'modified' as const,
              diagnostics: Object.freeze([Object.freeze({
                code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const,
              })]),
            }
        )),
        regexImplementationGroups: [Object.freeze({
          ...binding.regexImplementationGroups[0]!,
          observation: Object.freeze({
            kind: 'custom' as const,
            componentId: sourceComponentId,
          }),
        })],
      },
      recognition: { markerCount: 0, releases: [] },
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: HASH, byteLength: 1 },
        releases: [],
        withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
    });
    expect(custom.components.filter(({ implementation }) => implementation != null))
      .toEqual([expect.objectContaining({
        id: sourceComponentId,
        implementation: expect.objectContaining({
          observation: { kind: 'custom', componentId: sourceComponentId },
        }),
        entries: [expect.objectContaining({
          bindingStatus: 'modified',
          diagnostics: [expect.objectContaining({
            code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
            effect: 'warning',
          })],
        })],
      })]);
    expect(custom.availableComponents.filter(
      ({ id }) => id === sourceComponentId || id === generatedComponentId,
    ).map(({ id }) => id)).toEqual([sourceComponentId, generatedComponentId]);

    const customWorkshop = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: {
        ...binding,
        entries: binding.entries.map((entry) => entry.entryId !== sourceEntryId
          || entry.sourceIndex === null
          || entry.implementation === undefined
          ? entry
          : {
              ...entry,
              entryId: generatedEntryId,
              status: 'modified' as const,
              implementation: {
                ...entry.implementation,
                role: 'generated' as const,
                peerEntryId: sourceEntryId,
              },
              diagnostics: [{
                code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const,
              }],
            }),
        regexImplementationGroups: [Object.freeze({
          ...binding.regexImplementationGroups[0]!,
          observation: Object.freeze({
            kind: 'custom' as const,
            componentId: generatedComponentId,
          }),
        })],
      },
      recognition: { markerCount: 0, releases: [] },
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: HASH, byteLength: 1 },
        releases: [],
        withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
    });
    expect(customWorkshop.components.filter(
      ({ implementation }) => implementation != null,
    )).toEqual([expect.objectContaining({
      id: generatedComponentId,
      implementation: expect.objectContaining({
        role: 'generated',
        observation: { kind: 'custom', componentId: generatedComponentId },
      }),
      entries: [expect.objectContaining({ bindingStatus: 'modified' })],
    })]);
  });

  it('projects exact imported versions and switches without changing local state', () => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.components.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      'daoyuan.optional',
    ]);
    expect(actual.components[0]).toMatchObject({ version: '5.2.0' });
    expect(localPreviewRuntimeStatusV1(actual.components[0]?.entries ?? []))
      .toBe('disabled');
    expect(localPreviewRuntimeStatusV1(actual.components[1]?.entries ?? []))
      .toBe('unknown');
    expect(actual.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      selectedRelease: { version: '1.0.0', artifactSha256: HASH },
    });
    expect(actual.packages[0]?.entries).toEqual([expect.objectContaining({
      entryId: ENTRY_ID,
      enabled: true,
      defaultEnabled: false,
    })]);
    expect(localPreviewRuntimeStatusV1(actual.packages[0]?.entries ?? []))
      .toBe('unknown');
    expect(actual.diagnostics).toContainEqual({
      code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      effect: 'warning',
    });
    expect(actual.closureStatus).toBe('complete');
  });

  it('keeps a source-backed component inactive until every member has a locator', () => {
    const baseline = exactBinding();
    const binding = Object.freeze({
      ...baseline,
      entries: Object.freeze(baseline.entries.map((entry) => (
        entry.entryId === 'daoyuan.regex.optional'
          ? Object.freeze({
              ...entry,
              status: 'unmatched' as const,
              sourceIndex: null,
              enabled: null,
              diagnostics: Object.freeze([Object.freeze({
                code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' as const,
              })]),
            })
          : entry
      ))),
    }) as LocalCardManifestBindingV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.availableComponents.map(({ id }) => id)).toContain('daoyuan.optional');
    expect(actual.components.map(({ id }) => id)).not.toContain('daoyuan.optional');
  });

  it('turns controller ownership findings into blocking actual diagnostics', () => {
    const capturedSnapshot = Object.freeze({
      ...snapshot(),
      format: 'workshop-tavern-snapshot' as const,
      coverage: COMPLETE_COVERAGE,
      tavern: Object.freeze({
        snapshotId: 'snapshot_0123456789',
        installation: null,
        componentSelection: null,
        diagnostics: Object.freeze([Object.freeze({
          code: 'ownership-ambiguous' as const,
        })]),
        worldbookSources: Object.freeze([]),
        regexSources: Object.freeze([]),
        scriptSources: Object.freeze([]),
        unusableItems: Object.freeze([]),
      }),
    }) as LocalSnapshotV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: capturedSnapshot,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_OWNERSHIP_AMBIGUOUS',
      effect: 'blocking',
    });
  });

  it('turns controller ownership evidence into blocking diagnostic subjects', () => {
    const capturedSnapshot = Object.freeze({
      ...snapshot(),
      format: 'workshop-tavern-snapshot' as const,
      coverage: COMPLETE_COVERAGE,
      tavern: Object.freeze({
        snapshotId: 'snapshot_0123456789',
        installation: null,
        componentSelection: null,
        diagnostics: Object.freeze([Object.freeze({
          code: 'ownership-ambiguous' as const,
          ownership: { candidates: [], omittedCandidateCount: 3 },
        })]),
        worldbookSources: Object.freeze([]),
        regexSources: Object.freeze([]),
        scriptSources: Object.freeze([]),
        unusableItems: Object.freeze([]),
      }),
    }) as LocalSnapshotV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: capturedSnapshot,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_OWNERSHIP_AMBIGUOUS',
      effect: 'blocking',
      subjects: [{ kind: 'ownership', candidates: [], omittedCandidateCount: 3 }],
    });
  });

  it.each([
    ['primaryWorldbook', 356, 'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED'],
    ['characterRegexes', 'third-party', 'TAVERN_THIRD_PARTY_REGEXES_SKIPPED'],
    ['globalRegexes', 'third-party', 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED'],
    ['presetRegexes', 'third-party', 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED'],
  ] as const)('names unusable %s items in a non-blocking warning', (scope, id, code) => {
    const base = tavernSnapshot(null);
    const unusableItems = Array.from({ length: 18 }, (_, index) => ({
      scope, position: index + 1, id, name: `Third-party ${index}`, enabled: true,
    }));
    const actual = createLocalPreviewActualStateV1({
      snapshot: { ...base, tavern: { ...base.tavern!, unusableItems } } as unknown as LocalSnapshotV1,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics).toContainEqual({
      code,
      effect: 'warning',
      subjects: [{
        kind: 'third-party-entries',
        entries: unusableItems.slice(0, 16).map(({ name }) => ({
          uid: typeof id === 'number' ? id : null, name,
        })),
        omittedCount: 2,
      }],
    });
  });

  it('keeps a notice from a newer Tavern script as a warning that withholds a clean verdict', () => {
    const base = tavernSnapshot(null);
    const actual = createLocalPreviewActualStateV1({
      snapshot: { ...base, tavern: {
        ...base.tavern!,
        diagnostics: [{ code: 'future-host-notice', detail: { kept: true } }],
      } } as unknown as LocalSnapshotV1,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_CAPTURE_NOTICE_UNRECOGNIZED', effect: 'warning',
    });
    expect(evaluateLocalPreviewVerdictV1({
      state: createLocalPreviewProposalStateV1(actual),
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({
      verdict: 'valid-with-warnings',
      diagnosticCodes: expect.arrayContaining(['TAVERN_CAPTURE_NOTICE_UNRECOGNIZED']),
    });
  });

  it('propagates a missing Tavern observable hash without claiming content changed', () => {
    const baseline = exactBinding();
    const binding = Object.freeze({
      ...baseline,
      entries: Object.freeze([
        Object.freeze({
          ...baseline.entries[0]!,
          status: 'unverified' as const,
          diagnostics: Object.freeze([Object.freeze({
            code: 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING' as const,
          })]),
        }),
        baseline.entries[1]!,
      ]),
    }) as LocalCardManifestBindingV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.components[0]?.entries[0]).toMatchObject({
      bindingStatus: 'unverified',
      diagnostics: [{
        code: 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
        effect: 'warning',
      }],
    });
    expect(actual.diagnostics).toContainEqual({
      code: 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
      effect: 'warning',
    });
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
    }));
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({ effect: 'blocking' }));
    const changed = applyLocalPreviewDirectSwitchActionV1(createLocalPreviewProposalStateV1(actual), {
      actionId: 'toggle-without-content-baseline',
      action: { kind: 'set-entry-enabled', owner: { kind: 'component', id: actual.components[0]!.id },
        entryId: actual.components[0]!.entries[0]!.entryId, enabled: true },
    });
    expect(changed.components[0]?.entries[0]).toMatchObject({ enabled: true, editable: true });

  });

  it('fails closed when an identified release lacks its authenticated document', () => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: exactBinding(),
      recognition: recognition(),
      closure: Object.freeze({
        ...closure(),
        releases: Object.freeze([]),
        usage: Object.freeze({ releases: 0, releaseDocumentBytes: 0, entries: 0 }),
      }),
    });

    expect(actual.closureStatus).toBe('incomplete');
    expect(actual.packages[0]?.diagnostics).toContainEqual({
      code: 'PACKAGE_RELEASE_DOCUMENT_MISSING',
      effect: 'no-verdict',
    });
  });

  it('keeps contradictory observations diagnostic-only instead of choosing a release', () => {
    const second = Object.freeze({
      ...recognition().releases[0],
      version: '2.0.0',
      diagnostics: Object.freeze([Object.freeze({
        code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION' as const,
        effect: 'blocking' as const,
      })]),
    });
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: exactBinding(),
      recognition: Object.freeze({
        markerCount: 2,
        releases: Object.freeze([recognition().releases[0]!, second]),
      }),
      closure: closure(),
    });

    expect(actual.packages[0]?.selectedRelease).toBeNull();
    expect(actual.packages[0]?.observedReleases).toHaveLength(2);
    expect(actual.diagnostics).toContainEqual({
      code: 'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
      effect: 'blocking',
    });
  });

  it('retains every unselected entry subject while deduplicating global diagnostic codes', () => {
    const binding = exactBinding();
    const entries = binding.entries.map((entry) => ({
      ...entry,
      status: 'ambiguous' as const,
      sourceIndex: null,
      enabled: null,
      diagnostics: [{
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' as const,
        locatorEvidence: {
          entryId: entry.entryId,
          sourceType: entry.kind === 'regex' ? 'regex' as const : 'worldbook' as const,
          expected: { sourceId: entry.entryId, sourceName: 'Expected' },
          candidates: [{ sourceIndex: 0, sourceId: entry.entryId, sourceName: 'Renamed' }],
        },
      }],
    }));
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot({
        kind: 'component-selection',
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        planHash: HASH,
        coreVersion: '5.2.0',
        cardManifestHash: binding.cardManifestHash!,
        selectedComponentIds: [],
      }),
      binding: { ...binding, entries }, recognition: recognition(), closure: closure(),
    });
    expect(actual.components.map(({ id }) => id)).toEqual(['daoyuan.core']);
    expect(actual.diagnostics.filter(({ code }) => code === 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'))
      .toEqual([{
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning',
        subjects: entries.map(({ diagnostics }) => ({ kind: 'entry-locator', ...diagnostics[0]!.locatorEvidence })),
      }]);
  });

  it('retains both sides of external Regex conflicts without retired metadata diagnostics', () => {
    const base = tavernSnapshot(null);
    const extensions = ['first-extension', 'second-extension'].map((id) => ({
      id, versionRange: '>=4.8.14', installed: true as const,
      enabled: false, type: 'local' as const, version: '4.7.0',
    }));
    const externalRegexes = (['global', 'preset'] as const).map((scope) => ({
      scope, position: 1, effectiveEnabled: true, id: 'private', name: `${scope} filter`,
    }));
    const actual = createLocalPreviewActualStateV1({
      snapshot: {
        ...base, environment: { ...base.environment, extensions },
        externalRegexes,
      } as unknown as LocalSnapshotV1,
      binding: exactBinding(), recognition: recognition(), closure: closure(),
    });
    expect(actual.diagnostics.filter(({ code }) => code.startsWith('TAVERN_EXTENSION_'))).toEqual([]);
    expect(actual.diagnostics.find(({ code }) => code === 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT'))
      .toEqual({
        code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
        subjects: externalRegexes.map(({ scope, id, name }) => ({
          kind: 'regex-conflict', id, characterNames: ['private'], externalName: name, scope,
        })),
      });
  });

  it.each(['global', 'preset'] as const)(
    'reports conflicts with usable and unusable %s Regex alike', (scope) => {
      const base = tavernSnapshot(null);
      const actual = createLocalPreviewActualStateV1({
        snapshot: {
          ...base,
          externalRegexes: [
            { scope, position: 1, effectiveEnabled: true, id: 'private', name: 'Same ID' },
            // An unusable item keeps its ID even when its name could not be read.
            { scope, position: 2, effectiveEnabled: true, id: 'private', name: null },
            { scope, position: 3, effectiveEnabled: true, id: null, name: 'No ID' },
          ],
        } as unknown as LocalSnapshotV1,
        binding: exactBinding(), recognition: recognition(), closure: closure(),
      });

      expect(actual.diagnostics.filter(({ code }) => code === 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT'))
        .toEqual([{
          code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
          subjects: ['Same ID', null].map((externalName) => ({
            kind: 'regex-conflict', id: 'private', characterNames: ['private'], externalName, scope,
          })),
        }]);
      expect(evaluateLocalPreviewVerdictV1({
        state: createLocalPreviewProposalStateV1(actual),
        phase: 'complete',
        closureComplete: true,
      })).toMatchObject({
        verdict: 'valid-with-warnings',
        diagnosticCodes: expect.arrayContaining(['TAVERN_EXTERNAL_REGEX_ID_CONFLICT']),
      });
    },
  );

  it('reports a conflict with an unusable character Regex that runs', () => {
    const base = tavernSnapshot(null);
    const actual = createLocalPreviewActualStateV1({
      snapshot: {
        ...base,
        tavern: { ...base.tavern!, unusableItems: [
          { scope: 'characterRegexes', position: 2, id: 'unusable-character', name: null, enabled: true },
          { scope: 'characterRegexes', position: 3, id: 'switched-off', name: 'Off', enabled: false },
        ] },
        externalRegexes: ['unusable-character', 'switched-off'].map((id, index) => ({
          scope: 'global', position: index + 1, id, name: 'Global', effectiveEnabled: true,
        })),
      } as unknown as LocalSnapshotV1,
      binding: exactBinding(), recognition: recognition(), closure: closure(),
    });

    expect(actual.diagnostics.filter(({ code }) => code === 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT'))
      .toEqual([{
        code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
        subjects: [{
          kind: 'regex-conflict', id: 'unusable-character', characterNames: [null],
          externalName: 'Global', scope: 'global',
        }],
      }]);
  });

  it('ignores historical helper metadata while retaining Regex execution diagnostics', () => {
    const environmentSnapshot = Object.freeze({
      ...tavernSnapshot(null),
      coverage: COMPLETE_COVERAGE,
      environment: Object.freeze({
        runtime: Object.freeze({
          sillyTavernVersion: '1.18.0',
          tavernHelperVersion: '4.7.0',
        }),
        extensions: Object.freeze([Object.freeze({
          id: 'JS-Slash-Runner',
          versionRange: '>=4.8.14',
          installed: true,
          enabled: true,
          type: 'local',
          version: '4.7.0',
        })]),
        regexExecution: Object.freeze({
          extensionEnabled: true,
          characterAllowed: true,
          activePreset: null,
        }),
      }),
      externalRegexes: Object.freeze([Object.freeze({
        scope: 'global',
        position: 1,
        id: 'private',
        name: 'Global filter',
        effectiveEnabled: true,
      })]),
    }) as unknown as LocalSnapshotV1;

    const actual = createLocalPreviewActualStateV1({
      snapshot: environmentSnapshot,
      binding: Object.freeze({
        ...exactBinding(),
        coverage: COMPLETE_COVERAGE,
      }) as LocalCardManifestBindingV1,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics).toEqual(expect.arrayContaining([
      {
        code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT',
        effect: 'warning',
        subjects: [{ kind: 'regex-conflict', id: 'private', characterNames: ['private'], externalName: 'Global filter', scope: 'global' }],
      },
    ]));

    const missing = createLocalPreviewActualStateV1({
      snapshot: Object.freeze({
        ...environmentSnapshot,
        externalRegexes: Object.freeze([]),
        environment: Object.freeze({
          ...environmentSnapshot.environment,
          extensions: Object.freeze([Object.freeze({
            id: 'JS-Slash-Runner',
            versionRange: '>=4.8.14',
            installed: false,
          })]),
        }),
      }) as unknown as LocalSnapshotV1,
      binding: Object.freeze({
        ...exactBinding(),
        coverage: COMPLETE_COVERAGE,
      }) as LocalCardManifestBindingV1,
      recognition: recognition(),
      closure: closure(),
    });
    expect(missing.diagnostics.filter(({ code }) => code.startsWith('TAVERN_EXTENSION_'))).toEqual([]);

    const gated = createLocalPreviewActualStateV1({
      snapshot: Object.freeze({
        ...environmentSnapshot,
        projection: Object.freeze({
          ...environmentSnapshot.projection,
          regexes: Object.freeze(environmentSnapshot.projection.regexes.map(
            (entry) => Object.freeze({ ...entry, effectiveEnabled: false }),
          )),
        }),
        externalRegexes: Object.freeze([Object.freeze({
          ...environmentSnapshot.externalRegexes[0]!,
          effectiveEnabled: false,
        })]),
        environment: Object.freeze({
          ...environmentSnapshot.environment,
          extensions: Object.freeze([]),
          regexExecution: Object.freeze({
            extensionEnabled: true,
            characterAllowed: false,
            activePreset: null,
          }),
        }),
      }) as unknown as LocalSnapshotV1,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });
    expect(gated.components.find(({ id }) => id === 'daoyuan.optional')?.entries[0])
      .toMatchObject({ enabled: true, effectiveEnabled: false });
    expect(gated.diagnostics).toContainEqual({
      code: 'TAVERN_CHARACTER_REGEX_NOT_ALLOWED',
      effect: 'warning',
    });
    expect(gated.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT',
    }));

  });

  it.each([
    ['current runtime', '1.18.0', true],
    ['historical runtime', '1.16.9', true],
    ['invalid runtime metadata', 'invalid-version', true],
    ['unobserved runtime', null, false],
  ])('ignores %s for Tavern admission', (
    _caseName,
    sillyTavernVersion,
    runtimeCovered,
  ) => {
    const baseline = tavernSnapshot(null);
    const actual = createLocalPreviewActualStateV1({
      snapshot: Object.freeze({
        ...baseline,
        coverage: Object.freeze({
          ...baseline.coverage,
          runtime: runtimeCovered,
        }),
        environment: Object.freeze({
          ...baseline.environment,
          runtime: sillyTavernVersion === null
            ? null
            : Object.freeze({
                sillyTavernVersion,
                tavernHelperVersion: '4.8.19',
              }),
        }),
      }) as LocalSnapshotV1,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.diagnostics
      .filter(({ code }) => code.startsWith('TAVERN_RUNTIME_VERSION_')))
      .toEqual([]);
  });

  it('keeps an unobserved Regex execution gate unknown', () => {
    const baseline = tavernSnapshot(null);
    const actual = createLocalPreviewActualStateV1({
      snapshot: Object.freeze({
        ...baseline,
        coverage: Object.freeze({
          ...baseline.coverage,
          regexExecution: false,
          characterScripts: false,
          scriptExecution: false,
        }),
        environment: Object.freeze({
          ...baseline.environment,
          regexExecution: null,
          scriptExecution: null,
        }),
        projection: Object.freeze({
          ...baseline.projection,
          regexes: Object.freeze(baseline.projection.regexes.map((entry) => (
            Object.freeze({ ...entry, effectiveEnabled: null })
          ))),
        }),
      }) as LocalSnapshotV1,
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.regexExecution).toBeNull();
    expect(actual.components.flatMap(({ entries }) => entries)
      .find(({ kind }) => kind === 'regex'))
      .toMatchObject({ enabled: true, effectiveEnabled: null });
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'TAVERN_REGEX_EXTENSION_DISABLED',
    }));
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({
      code: 'TAVERN_CHARACTER_REGEX_NOT_ALLOWED',
    }));
  });
});

describe('local preview actual state for Tavern Helper scripts', () => {
  it('names a failed script through the existing unreadable notice and item details', () => {
    const baseline = tavernSnapshot(null);
    const actual = createLocalPreviewActualStateV1({
      snapshot: { ...baseline, scriptIssues: [{ position: 2, id: 'broken-script', name: 'Broken tool', enabled: true }] },
      binding: exactBinding(), recognition: recognition(), closure: closure(),
    });
    expect(actual.diagnostics).toContainEqual({ code: 'TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE', effect: 'warning',
      subjects: [{ kind: 'third-party-entries', entries: [{ uid: null, name: 'Broken tool · broken-script' }], omittedCount: 0 }],
    });
  });
  function scriptActual(characterEnabled: boolean) {
    const baseline = tavernSnapshot(null);
    const script = {
      id: '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0c',
      name: 'Status panel',
      enabled: true,
      content: 'globalThis.status = 1;',
      info: '',
      button: { enabled: true, buttons: [] },
      data: {},
      export_with: { data: true, button: true },
    };
    const snapshotWithScript: LocalSnapshotV1 = {
      ...baseline,
      environment: { ...baseline.environment, scriptExecution: { characterEnabled } },
      projection: {
        ...baseline.projection,
        scripts: [{
          kind: 'script',
          sourceIndex: 0,
          locator: { sourceId: script.id, sourceName: script.name },
          enabled: true,
          effectiveEnabled: characterEnabled,
          contentIdentity: { kind: 'source-record', value: script },
        }],
      },
    };
    const scriptRecognition: InstalledPackageRecognitionV1 = {
      ...recognition(),
      releases: recognition().releases.map((release) => ({
        ...release,
        entries: [{ entryId: ENTRY_ID, sources: [{ kind: 'script', sourceIndex: 0 }] }],
      })),
    };
    const scriptClosure = {
      ...closure(),
      releases: closure().releases.map((release) => ({
        ...release,
        document: {
          ...release.document,
          entries: { [ENTRY_ID]: { type: 'script', defaultEnabled: true, content: script } },
        },
      })),
    } as unknown as HydratedReleaseDocumentClosureV1;
    return createLocalPreviewActualStateV1({
      snapshot: snapshotWithScript,
      binding: exactBinding(),
      recognition: scriptRecognition,
      closure: scriptClosure,
    });
  }

  it('keeps an enabled script installed while Helper\'s character switch is off', () => {
    const actual = scriptActual(false);
    expect(actual.scriptExecution).toEqual({ characterEnabled: false });
    expect(actual.packages[0]?.entries).toEqual([expect.objectContaining({
      entryId: ENTRY_ID,
      kind: 'script',
      enabled: true,
      effectiveEnabled: false,
      defaultEnabled: true,
      diagnostics: [],
    })]);
    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_CHARACTER_SCRIPTS_DISABLED',
      effect: 'warning',
    });
    // The proposal keeps the user's switch; only the running state is gated.
    const proposal = createLocalPreviewProposalStateV1(actual);
    expect(proposal.packages[0]?.entries[0]).toMatchObject({ enabled: true, effectiveEnabled: false });
  });

  it('reports a running script when the character switch is on', () => {
    const actual = scriptActual(true);
    expect(actual.packages[0]?.entries[0]).toMatchObject({ enabled: true, effectiveEnabled: true });
    expect(actual.diagnostics.map(({ code }) => code))
      .not.toContain('TAVERN_CHARACTER_SCRIPTS_DISABLED');
  });
});
