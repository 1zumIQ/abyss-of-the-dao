import { completeTavernCoverage as COMPLETE_COVERAGE } from '../../testing/tavern-snapshot';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { workshopTavernCapturedInstallationSummarySchemaV3, type WorkshopTavernInstallationOwnership } from '@daoyuan/domain/tavern';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { encodeRegistryCanonicalJson } from '@daoyuan/domain/registry/snapshot';
import {
  decodeReleaseDocumentWire,
  releaseDocumentWireSchemaV2,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import { createLocalPreviewCoreReplacementSource } from './core-originals';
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
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolSupersededReplaceStrings } from '@daoyuan/domain/tavern/character-regex-contract';
import { projectWorkshopDymodRegexObservableV2 } from '@daoyuan/rules/tavern-projection';

import type { LocalPreviewReplacementAnalysis } from './replacements';
import {
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  executeLocalPreviewProposalActionV1,
  hydrateLocalPreviewActualStateV1,
  localPreviewEntryGroupMembersV1,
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

/** A Tavern capture: no component selection exists any more, only native switches. */
function tavernSnapshot(): LocalSnapshotV1 {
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
      entryGroups: Object.freeze([Object.freeze({
        id: 'daoyuan.optional',
        displayName: 'Optional',
        description: '',
        memberEntryIds: Object.freeze(['daoyuan.regex.optional']),
      })]),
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
            operation: 'add',
            defaultEnabled: false,
            content: Object.freeze({}),
          }),
        }),
        dependencies: Object.freeze({}),
        conflicts: Object.freeze({}),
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
      const baseline = tavernSnapshot();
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
          installation: workshopTavernCapturedInstallationSummarySchemaV3.parse({
            replacements: [],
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
    const baseline = tavernSnapshot();
    if (baseline.tavern === null) throw new TypeError('Expected Tavern snapshot');
    const packageLedger = (packageId: string, installationOwnership: WorkshopTavernInstallationOwnership) => ({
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
    const baseline = tavernSnapshot();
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
    const baseline = tavernSnapshot();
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

  it('reports unmanaged Worldbook locators as a save blocker', () => {
    const captured = tavernSnapshot();
    const entries = [{ name: 'Personal rule', uid: 103 }];
    const actual = createLocalPreviewActualStateV1({
      snapshot: {
        ...captured,
        tavern: {
          ...captured.tavern!,
          diagnostics: [{
            code: 'installation-drift',
            unmanagedWorldbookEntries: { entries, omittedCount: 1 },
          }],
        },
      },
      binding: exactBinding(),
      recognition: recognition(),
      closure: null,
    });

    expect(actual.diagnostics).toContainEqual({
      code: 'TAVERN_UNMANAGED_WORLDBOOK_ENTRIES',
      effect: 'blocking',
      subjects: [{ kind: 'third-party-entries', entries, omittedCount: 1 }],
    });
  });

  it('reads the exact card as one core owning every built-in entry', () => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot(),
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.regexExecution).toEqual({
      extensionEnabled: true,
      characterAllowed: true,
      activePreset: null,
    });
    expect(actual).not.toHaveProperty('components');
    expect(actual).not.toHaveProperty('availableComponents');
    expect(actual.core).toEqual({
      kind: 'core',
      id: 'daoyuan.core',
      version: '5.2.0',
      entries: [
        expect.objectContaining({
          entryId: 'daoyuan.regex.optional', kind: 'regex', enabled: true, defaultEnabled: false,
          bindingStatus: 'exact',
        }),
        expect.objectContaining({
          entryId: 'daoyuan.worldbook.core', kind: 'worldbook', enabled: false, defaultEnabled: true,
          bindingStatus: 'modified',
        }),
      ],
      entryGroups: [{
        id: 'daoyuan.optional',
        displayName: 'Optional',
        description: '',
        memberEntryIds: ['daoyuan.regex.optional'],
      }],
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED', effect: 'warning' }],
    });
  });

  it('keeps observed switches exactly, including an Entry Group that is entirely off', () => {
    const baseline = exactBinding();
    const binding = {
      ...baseline,
      entries: baseline.entries.map((entry) => entry.entryId === 'daoyuan.regex.optional'
        ? { ...entry, enabled: false }
        : entry),
    } as LocalCardManifestBindingV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: tavernSnapshot(),
      binding,
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.core?.entries.map(({ entryId, enabled }) => ({ entryId, enabled }))).toEqual([
      { entryId: 'daoyuan.regex.optional', enabled: false },
      { entryId: 'daoyuan.worldbook.core', enabled: false },
    ]);
    expect(actual.core?.entryGroups.map(({ id }) => id)).toEqual(['daoyuan.optional']);
    expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({ effect: 'blocking' }));
    // Importing never turns an all-off group back on or drops it.
    const proposal = createLocalPreviewProposalStateV1(actual);
    expect(proposal.core?.entries.map(({ entryId, enabled, source }) => ({ entryId, enabled, source }))).toEqual([
      { entryId: 'daoyuan.regex.optional', enabled: false, source: 'actual' },
      { entryId: 'daoyuan.worldbook.core', enabled: false, source: 'actual' },
    ]);
    expect(localPreviewEntryGroupMembersV1(proposal, 'daoyuan.optional')).toEqual([{
      entryId: 'daoyuan.regex.optional', enabled: false, editable: true, effectiveDefault: false,
    }]);
  });

  it.each(['ambiguous', 'invalid-switch', 'unmatched'] as const)(
    'keeps a member with %s evidence in its Entry Group as unavailable without blocking',
    (condition) => {
      const baseline = exactBinding();
      const binding = {
        ...baseline,
        entries: baseline.entries.map((entry) => {
          if (entry.entryId !== 'daoyuan.regex.optional') return entry;
          return condition === 'invalid-switch'
            ? { ...entry, status: 'exact' as const, sourceIndex: 0, enabled: null }
            : {
                ...entry,
                status: condition,
                sourceIndex: null,
                enabled: null,
                diagnostics: [{
                  code: condition === 'ambiguous'
                    ? 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' as const
                    : 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' as const,
                }],
              };
        }),
      } as LocalCardManifestBindingV1;
      const actual = createLocalPreviewActualStateV1({
        snapshot: tavernSnapshot(), binding, recognition: recognition(), closure: closure(),
      });

      expect(actual.core?.entryGroups[0]?.memberEntryIds).toEqual(['daoyuan.regex.optional']);
      expect(actual.core?.entries.find(({ entryId }) => entryId === 'daoyuan.regex.optional'))
        .toMatchObject({ enabled: null });
      expect(actual.diagnostics).not.toContainEqual(expect.objectContaining({ effect: 'blocking' }));
      const members = localPreviewEntryGroupMembersV1(createLocalPreviewProposalStateV1(actual), 'daoyuan.optional');
      expect(members).toEqual([expect.objectContaining({ entryId: 'daoyuan.regex.optional', enabled: null })]);
    },
  );

  it('keeps host-gated switches beside the observed native switch', () => {
    const inputSnapshot = tavernSnapshot();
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
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(createLocalPreviewProposalStateV1(actual).core?.entries).toEqual([
      expect.objectContaining({ entryId: 'daoyuan.regex.optional', enabled: true, effectiveEnabled: false }),
      expect.objectContaining({ entryId: 'daoyuan.worldbook.core', enabled: false }),
    ]);
  });

  it('keeps an Entry Group to the members the exact card still has', () => {
    const baseline = exactBinding();
    if (baseline.status !== 'exact') throw new TypeError('Expected exact binding');
    const binding = {
      ...baseline,
      manifest: {
        ...baseline.manifest,
        entryGroups: [{
          ...baseline.manifest.entryGroups[0]!,
          memberEntryIds: ['daoyuan.regex.optional', 'daoyuan.worldbook.core'],
        }, {
          id: 'daoyuan.lore',
          displayName: 'Lore',
          description: '',
          memberEntryIds: ['daoyuan.worldbook.core'],
        }],
      },
    } as LocalCardManifestBindingV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(), binding, recognition: recognition(), closure: closure(),
    });

    // An entry in two groups is one entry with one switch.
    expect(actual.core?.entries.filter(({ entryId }) => entryId === 'daoyuan.worldbook.core')).toHaveLength(1);
    expect(actual.core?.entryGroups.map(({ id, memberEntryIds }) => ({ id, memberEntryIds }))).toEqual([
      { id: 'daoyuan.optional', memberEntryIds: ['daoyuan.regex.optional', 'daoyuan.worldbook.core'] },
      { id: 'daoyuan.lore', memberEntryIds: ['daoyuan.worldbook.core'] },
    ]);
  });

  it('has no core for an unsupported card', () => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: {
        status: 'unsupported-card', coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1, coreVersion: null,
        cardManifestHash: null, matchedNameKind: null, manifest: null, entries: [],
        diagnostics: [{ code: 'CARD_MANIFEST_NAME_MISMATCH' }],
      },
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual).toMatchObject({ cardContext: 'unsupported-card', core: null, coreVersion: null });
  });

  it('projects exact imported versions and switches without changing local state', () => {
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: exactBinding(),
      recognition: recognition(),
      closure: closure(),
    });

    expect(actual.core).toMatchObject({ id: 'daoyuan.core', version: '5.2.0' });
    expect(actual.core?.entries.map(({ entryId, enabled }) => ({ entryId, enabled }))).toEqual([
      { entryId: 'daoyuan.regex.optional', enabled: true },
      { entryId: 'daoyuan.worldbook.core', enabled: false },
    ]);
    expect(localPreviewRuntimeStatusV1(actual.core?.entries ?? [])).toBe('unknown');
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

  it('blocks an installed ineligible historical release while keeping its observed inventory', async () => {
    const ineligibleClosure = {
      ...closure(),
      releases: closure().releases.map((release) => ({
        ...release,
        document: {
          ...release.document,
          conflicts: { 'daoyuan.unknown.injection': '^5.2.0' },
        },
      })),
    } as unknown as HydratedReleaseDocumentClosureV1;
    const actual = createLocalPreviewActualStateV1({
      snapshot: snapshot(),
      binding: exactBinding(),
      recognition: recognition(),
      closure: ineligibleClosure,
    });

    expect(actual.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      selectedRelease: { version: '1.0.0', artifactSha256: HASH },
      entries: [{ entryId: ENTRY_ID, enabled: true }],
    });
    expect(actual.packages[0]?.diagnostics).toContainEqual({
      code: 'PACKAGE_RELEASE_INELIGIBLE',
      effect: 'blocking',
      subjects: [{
        kind: 'release-ineligible',
        packageId: PACKAGE_ID,
        version: '1.0.0',
        componentIds: ['daoyuan.unknown.injection'],
      }],
    });
    const proposal = createLocalPreviewProposalStateV1(actual);
    // Import never deletes or converts it: the proposal keeps the observed release.
    expect(proposal.packages[0]).toMatchObject({ id: PACKAGE_ID, version: '1.0.0', provenance: 'actual' });
    expect(evaluateLocalPreviewVerdictV1({ state: proposal, phase: 'complete', closureComplete: true }))
      .toMatchObject({ verdict: 'invalid', diagnosticCodes: expect.arrayContaining(['PACKAGE_RELEASE_INELIGIBLE']) });

    // Removing it lifts the block.
    const removed = await executeLocalPreviewProposalActionV1(proposal, {
      actionId: 'remove-ineligible',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      resolver: { resolve: async () => ({ status: 'resolved', packages: [], diagnosticCodes: [] }) },
      releaseDefaults: { hydrate: async () => ({ status: 'complete', releases: [], coreDefaults: [] }) },
    });
    expect(removed.packages.map(({ id }) => id)).toEqual([]);
    expect(evaluateLocalPreviewVerdictV1({ state: removed, phase: 'complete', closureComplete: true }).diagnosticCodes)
      .not.toContain('PACKAGE_RELEASE_INELIGIBLE');
  });

  describe('a built-in entry patched in place by installed packages', () => {
    const patchedRegex = {
      id: '01890d57-02d8-4cc1-98a1-123456789abc', scriptName: 'Optional', disabled: false,
      runOnEdit: false, findRegex: 'patched', trimStrings: [], replaceString: 'patched body',
      placement: [2 as const], substituteRegex: 0, minDepth: null, maxDepth: null,
      markdownOnly: false, promptOnly: false,
    };
    const installed = {
      targets: [{
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.optional' },
        kind: 'regex',
        ownerVersion: '5.2.0',
        declarations: [{ packageId: PACKAGE_ID, version: '1.0.0', entryId: ENTRY_ID }],
        status: 'merged',
        content: patchedRegex,
        changes: [],
      }],
      issues: [],
    } as const satisfies LocalPreviewReplacementAnalysis;

    it('recognizes the retired pool template in a local card without accepting unrelated Regex edits', () => {
      const { dlcPackageId, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
      const entryId = members[0]!.sourceEntryId;
      const base = modifiedBinding();
      if (base.status !== 'exact') throw new Error('Expected an exact card');
      const binding = {
        ...base, manifest: { ...base.manifest, entries: base.manifest.entries.filter(entry => entry.kind === 'regex').map(entry => ({ ...entry, entryId })) },
        entries: base.entries.filter(entry => entry.kind === 'regex').map(entry => ({ ...entry, entryId })),
      };
      const file = snapshot();
      const [replaceString] = workshopCharacterPoolSupersededReplaceStrings(binding.coreVersion, 0);
      const read = (runOnEdit: boolean) => {
        const capture: LocalSnapshotV1 = { ...file, projection: { ...file.projection, regexes: file.projection.regexes.map(entry => ({
          ...entry, contentIdentity: { kind: 'source-record', value: { ...patchedRegex, runOnEdit, replaceString } },
        })) } };
        return createLocalPreviewActualStateV1({
          snapshot: capture, binding, recognition: { markerCount: 0, releases: [] }, closure: null,
          core: createLocalPreviewCoreReplacementSource(binding, capture, new Map([[entryId, patchedRegex]])),
        }).core;
      };
      expect(read(false)?.installedBuiltinDlcs).toContain(dlcPackageId);
      expect(read(true)?.entries[0]?.bindingStatus).toBe('modified');
    });

    function capturedWith(content: typeof patchedRegex): LocalSnapshotV1 {
      const base = snapshot();
      return {
        ...base,
        projection: {
          ...base.projection,
          regexes: base.projection.regexes.map((entry) => ({
            ...entry,
            contentIdentity: { kind: 'tavern-observable', value: projectWorkshopDymodRegexObservableV2(content) },
          })),
        },
      } as unknown as LocalSnapshotV1;
    }

    /** The binding compares with the published original only, so a patched body reads as modified there. */
    function modifiedBinding(): LocalCardManifestBindingV1 {
      const baseline = exactBinding();
      return {
        ...baseline,
        entries: baseline.entries.map((entry) => entry.entryId === 'daoyuan.regex.optional'
          ? { ...entry, status: 'modified', diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' }] }
          : entry),
      } as LocalCardManifestBindingV1;
    }

    const patchedEntry = (actual: ReturnType<typeof createLocalPreviewActualStateV1>) => (
      actual.core?.entries.find(({ entryId }) => entryId === 'daoyuan.regex.optional')
    );

    it('restores the installed group default after import and the published default after removal', async () => {
      const entryId = 'daoyuan.regex.optional';
      const binding = modifiedBinding();
      const actual = createLocalPreviewActualStateV1({
        snapshot: capturedWith(patchedRegex),
        binding: {
          ...binding,
          entries: binding.entries.map(entry => entry.entryId === entryId && entry.enabled !== null
            ? { ...entry, enabled: false } : entry),
        },
        recognition: recognition(),
        closure: closure(),
        replacements: {
          ...installed,
          targets: [{ ...installed.targets[0]!, defaultEnabled: true }],
        },
      });
      const imported = createLocalPreviewProposalStateV1(actual);
      const members = (state: typeof imported) => localPreviewEntryGroupMembersV1(state, 'daoyuan.optional');
      expect(members(imported)).toMatchObject([{ enabled: false, effectiveDefault: true }]);
      const restored = applyLocalPreviewDirectSwitchActionV1(imported, {
        actionId: 'group-defaults',
        action: { kind: 'apply-entry-group', groupId: 'daoyuan.optional', action: 'restore-defaults' },
      });
      expect(members(restored)).toMatchObject([{ enabled: true }]);
      const removed = await executeLocalPreviewProposalActionV1(restored, {
        actionId: 'remove-provider',
        action: { kind: 'remove-package', packageId: PACKAGE_ID },
        resolver: { resolve: async () => ({ status: 'resolved', packages: [], diagnosticCodes: [] }) },
        releaseDefaults: { hydrate: async () => ({ status: 'complete', releases: [], coreDefaults: [] }) },
      });
      expect(members(removed)).toMatchObject([{ enabled: true, effectiveDefault: false }]);
    });

    it('is exact when its observed content equals the expected content, whatever its switch', () => {
      for (const content of [patchedRegex, { ...patchedRegex, disabled: true }]) {
        const actual = createLocalPreviewActualStateV1({
          snapshot: capturedWith(content),
          binding: modifiedBinding(),
          recognition: recognition(),
          closure: closure(),
          replacements: installed,
        });
        expect(patchedEntry(actual)).toMatchObject({ bindingStatus: 'exact', diagnostics: [] });
      }
    });

    it('is a local edit when its observed content differs from the expected content', () => {
      const actual = createLocalPreviewActualStateV1({
        snapshot: capturedWith({ ...patchedRegex, replaceString: 'edited here' }),
        binding: exactBinding(),
        recognition: recognition(),
        closure: closure(),
        replacements: installed,
      });
      expect(patchedEntry(actual)).toMatchObject({
        bindingStatus: 'modified',
        diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED', effect: 'warning' }],
      });
    });

    it('is unverified when its target could not be merged', () => {
      const actual = createLocalPreviewActualStateV1({
        snapshot: capturedWith(patchedRegex),
        binding: modifiedBinding(),
        recognition: recognition(),
        closure: closure(),
        replacements: {
          ...installed,
          targets: [{ ...installed.targets[0], status: 'conflict', conflicts: [], content: null }],
        },
      });
      expect(patchedEntry(actual)).toMatchObject({ bindingStatus: 'unverified', diagnostics: [] });
    });
  });

  it.each([
    { diagnostic: { code: 'ownership-ambiguous' }, expected: {} },
    {
      diagnostic: { code: 'ownership-ambiguous', ownership: { candidates: [], omittedCandidateCount: 3 } },
      expected: { subjects: [{ kind: 'ownership', candidates: [], omittedCandidateCount: 3 }] },
    },
  ])('projects a blocking ownership diagnostic with its available evidence %#', ({ diagnostic, expected }) => {
    const base = tavernSnapshot();
    const actual = createLocalPreviewActualStateV1({
      snapshot: { ...base, tavern: { ...base.tavern!, diagnostics: [diagnostic] } },
      binding: exactBinding(), recognition: recognition(), closure: closure(),
    });
    expect(actual.diagnostics).toContainEqual({ code: 'TAVERN_OWNERSHIP_AMBIGUOUS', effect: 'blocking', ...expected });
  });

  it.each([
    ['primaryWorldbook', 356, 'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED'],
    ['characterRegexes', 'third-party', 'TAVERN_THIRD_PARTY_REGEXES_SKIPPED'],
    ['globalRegexes', 'third-party', 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED'],
    ['presetRegexes', 'third-party', 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED'],
  ] as const)('names unusable %s items in a non-blocking warning', (scope, id, code) => {
    const base = tavernSnapshot();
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
    const base = tavernSnapshot();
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

    const lore = actual.core?.entries.find(({ entryId }) => entryId === 'daoyuan.worldbook.core');
    expect(lore).toMatchObject({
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
      action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: 'daoyuan.worldbook.core', enabled: true },
    });
    expect(changed.core?.entries.find(({ entryId }) => entryId === 'daoyuan.worldbook.core'))
      .toMatchObject({ enabled: true, editable: true });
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
      snapshot: tavernSnapshot(),
      binding: { ...binding, entries }, recognition: recognition(), closure: closure(),
    });
    expect(actual.core?.entries.map(({ entryId }) => entryId)).toEqual(['daoyuan.regex.optional', 'daoyuan.worldbook.core']);
    expect(actual.diagnostics.filter(({ code }) => code === 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'))
      .toEqual([{
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning',
        // One subject per entry, in the core's entry ID order.
        subjects: [...entries].sort((left, right) => left.entryId.localeCompare(right.entryId))
          .map(({ diagnostics }) => ({ kind: 'entry-locator', ...diagnostics[0]!.locatorEvidence })),
      }]);
  });

  it('retains both sides of external Regex conflicts without retired metadata diagnostics', () => {
    const base = tavernSnapshot();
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
      const base = tavernSnapshot();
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
    const base = tavernSnapshot();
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
      ...tavernSnapshot(),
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
    expect(gated.core?.entries.find(({ entryId }) => entryId === 'daoyuan.regex.optional'))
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
    const baseline = tavernSnapshot();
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
    const baseline = tavernSnapshot();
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
    expect(actual.core?.entries.find(({ kind }) => kind === 'regex'))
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
    const baseline = tavernSnapshot();
    const actual = createLocalPreviewActualStateV1({
      snapshot: { ...baseline, scriptIssues: [{ position: 2, id: 'broken-script', name: 'Broken tool', enabled: true }] },
      binding: exactBinding(), recognition: recognition(), closure: closure(),
    });
    expect(actual.diagnostics).toContainEqual({ code: 'TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE', effect: 'warning',
      subjects: [{ kind: 'third-party-entries', entries: [{ uid: null, name: 'Broken tool · broken-script' }], omittedCount: 0 }],
    });
  });
  function scriptActual(characterEnabled: boolean) {
    const baseline = tavernSnapshot();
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
