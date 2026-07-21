import { describe, expect, it } from 'vitest';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from './installed-package-recognition';
import type { LocalSnapshotV1 } from './local-snapshot';
import type { HydratedReleaseDocumentClosureV1 } from './release-document-closure';
import { createLocalPreviewActualStateV1 } from './actual-state';

const PACKAGE_ID = 'dlc:daoyuan.preview_fixture';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const HASH = 'a'.repeat(64);

function snapshot(): LocalSnapshotV1 {
  return Object.freeze({
    format: 'sillytavern-character-card-json',
    coverage: 'partial',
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
        diagnostics: Object.freeze([]),
      })]),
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

function exactBinding(): LocalCardManifestBindingV1 {
  return Object.freeze({
    status: 'exact',
    coverage: 'partial',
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
    expect(actual.components[0]).toMatchObject({ enabled: false, version: '5.2.0' });
    expect(actual.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      enabled: true,
      selectedRelease: { version: '1.0.0', artifactSha256: HASH },
    });
    expect(actual.packages[0]?.entries).toEqual([expect.objectContaining({
      entryId: ENTRY_ID,
      enabled: true,
      defaultEnabled: false,
    })]);
    expect(actual.diagnostics).toContainEqual({
      code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      effect: 'warning',
    });
    expect(actual.closureStatus).toBe('complete');
    expect(Object.isFrozen(actual)).toBe(true);
    expect(Object.isFrozen(actual.packages[0]?.entries)).toBe(true);
    expect(JSON.stringify(actual)).not.toContain('private');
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
});
