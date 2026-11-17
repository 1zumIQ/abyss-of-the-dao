import { createDymodTestWorldbook } from './testing/fixtures';

import { describe, expect, it } from 'vitest';
import { IMAGE_COMMENT_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH } from '@daoyuan/content/workshop-identity';

import { authoringDraftCodec, authoringDraftDataSchema, type AuthoringDraftData } from './draft';
import { draftSourceImageSchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { worldbookEntrySchemaV1, type WorldbookEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  dymodManifestSchemaV1,
  newPackageLocalNameSchema,
  packageLocalNameSchema,
  type DymodManifestV1,
} from './manifest';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
  entryIdSchema,
  packageIdSchemaV1,
} from './primitives';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const runId = '01890d57-02d8-7cc1-98a1-123456789abc';

function createWorldbookEntry(): WorldbookEntryV1 {
  return {
    ...createDymodTestWorldbook(),
    content: '',
  };
}

function createDraft(): AuthoringDraftData {
  return {
    contentVersion: dymodTestContentVersion,
    version: '',
    displayName: '',
    summary: '',
    tags: [],
    dependencies: { 'daoyuan.core': '' },
    conflicts: {},
    openingPresets: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow',
          worldbook: createWorldbookEntry(),
          images: [],
        },
      },
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [entryId],
      regexOrder: [],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: '',
    styles: {},
    assets: {},
  };
}
function createManifest(): DymodManifestV1 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    schemaVersion: 1,
    payload: {
      package: {
        type: 'mod',
        id: `mod:${name}`,
        name,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId,
      },
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'worldbook',
          path: `worldbooks/${entryId}.json`,
          defaultEnabled: true,
        },
      },
      ordering: {
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: [],
      },
      files: [{
        path: `worldbooks/${entryId}.json`,
        sha256: 'b'.repeat(64),
        byteLength: 12,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519',
      keyId: 'workshop-v1',
      value: 'A'.repeat(86),
    },
  };
}

describe('authoring draft codec', () => {
  it('keeps incomplete author input inside a versioned structure', () => {
    const draft = createDraft();
    expect(authoringDraftCodec.encode(draft)).toEqual({ schemaVersion: 4, data: draft });
    expect(authoringDraftCodec.decodeJson(authoringDraftCodec.encodeJson(draft))).toEqual({
      schemaVersion: 4,
      data: draft,
    });
  });

  it('strips same-version additions and rejects unknown future versions', () => {
    expect(authoringDraftDataSchema.parse({
      ...createDraft(),
      arbitrary: true,
    })).toEqual(createDraft());
    expect(authoringDraftCodec.decode({
      ...authoringDraftCodec.encode(createDraft()),
      arbitrary: true,
      data: {
        ...createDraft(),
        additiveDataField: true,
      },
    })).toEqual({
      schemaVersion: 4,
      data: createDraft(),
    });
    expect(authoringDraftCodec.safeDecode({
      schemaVersion: 5,
      data: createDraft(),
    }).success).toBe(false);
  });

  it('rejects unknown fields throughout nested draft objects', () => {
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      ordering: {
        ...createDraft().ordering,
        arbitrary: true,
      },
    }).success).toBe(false);

    const worldbook = createWorldbookEntry();
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      entries: {
        [entryId]: {
          type: 'worldbook',
          content: {
            displayName: 'Snow',
            worldbook: {
              ...worldbook,
              extensions: {
                ...worldbook.extensions,
                arbitrary: true,
              },
            },
            images: [],
          },
        },
      },
    }).success).toBe(false);

    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
    const blobId = `sha256:${'d'.repeat(64)}`;
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      assets: {
        [assetId]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          blobId,
          source: {
            kind: 'draft_private',
            privateObjectId: runId,
            blobId,
            arbitrary: true,
          },
        },
      },
    }).success).toBe(false);
  });

  it('preserves explicit unfinished form values until submission normalization', () => {
    const worldbook = createWorldbookEntry();
    const draft = {
      ...createDraft(),
      entries: {
        [entryId]: {
          type: 'character',
          content: {
            displayName: '',
            worldbook: {
              ...worldbook,
              insertion_order: '',
              extensions: {
                ...worldbook.extensions,
                probability: '',
                delay_until_recursion: 1,
              },
            },
            images: [{
              assetId: null,
              theme: '',
              tags: [''],
              comment: '',
            }],
          },
        },
      },
    };
    expect(authoringDraftDataSchema.safeParse(draft).success).toBe(true);
    // The release gate stays strict for the same unfinished numeric fields.
    expect(worldbookEntrySchemaV1.safeParse(draft.entries[entryId].content.worldbook).success)
      .toBe(false);
  });

  it('keeps only explicit empty image inputs beyond the upstream metadata contract', () => {
    const boundary = {
      assetId: null,
      theme: 't'.repeat(IMAGE_NAME_MAX_LENGTH),
      tags: ['g'.repeat(IMAGE_NAME_MAX_LENGTH)],
      comment: 'c'.repeat(IMAGE_COMMENT_MAX_LENGTH),
    };
    expect(draftSourceImageSchemaV1.safeParse(boundary).success).toBe(true);
    expect(draftSourceImageSchemaV1.safeParse({
      assetId: null,
      theme: '',
      tags: [''],
      comment: '',
    }).success).toBe(true);
    expect(draftSourceImageSchemaV1.safeParse({
      ...boundary,
      theme: 't'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(draftSourceImageSchemaV1.safeParse({
      ...boundary,
      tags: ['duplicate', 'duplicate'],
    }).success).toBe(false);
    expect(draftSourceImageSchemaV1.safeParse({
      ...boundary,
      comment: ' trailing ',
    }).success).toBe(false);
    expect(draftSourceImageSchemaV1.safeParse({
      ...boundary,
      comment: 'c'.repeat(IMAGE_COMMENT_MAX_LENGTH + 1),
    }).success).toBe(false);
  });

  it('uses the same canonical entity name in unfinished drafts and releases', () => {
    const boundary = createDraft();
    const boundaryEntry = boundary.entries[entryId];
    if (!boundaryEntry || boundaryEntry.type === 'regex' || boundaryEntry.type === 'script') {
      throw new TypeError('Expected an entity entry fixture');
    }
    boundaryEntry.content.displayName = '名'.repeat(IMAGE_NAME_MAX_LENGTH);
    expect(authoringDraftDataSchema.safeParse(boundary).success).toBe(true);

    for (const displayName of [
      '名'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
      'e\u0301',
      '名称\r别名',
    ]) {
      const invalid = structuredClone(boundary);
      const invalidEntry = invalid.entries[entryId];
      if (!invalidEntry || invalidEntry.type === 'regex' || invalidEntry.type === 'script') {
        throw new TypeError('Expected an entity entry fixture');
      }
      invalidEntry.content.displayName = displayName;
      expect(authoringDraftDataSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('bounds unfinished display fields without changing additive V1 decoding', () => {
    const boundary = {
      ...createDraft(),
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
      entries: {
        [entryId]: {
          ...createDraft().entries[entryId],
          content: {
            displayName: 'Snow',
            worldbook: {
              ...createWorldbookEntry(),
              comment: 'c'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH),
            },
            images: [],
          },
        },
      },
      additiveDataField: true,
    };
    const parsed = authoringDraftDataSchema.parse(boundary);
    expect(parsed).not.toHaveProperty('additiveDataField');
    expect(parsed).toMatchObject({
      displayName: boundary.displayName,
      summary: boundary.summary,
      entries: boundary.entries,
    });
    expect(authoringDraftDataSchema.safeParse({
      ...boundary,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(authoringDraftDataSchema.safeParse({
      ...boundary,
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(authoringDraftDataSchema.safeParse({
      ...boundary,
      entries: {
        [entryId]: {
          ...boundary.entries[entryId],
          content: {
            ...boundary.entries[entryId].content,
            worldbook: {
              ...boundary.entries[entryId].content.worldbook,
              comment: 'c'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH + 1),
            },
          },
        },
      },
    }).success).toBe(false);
  });

  it('requires exact content ordering and resolvable stable references', () => {
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      ordering: { ...createDraft().ordering, worldbookOrder: [] },
    }).success).toBe(false);
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      ordering: { ...createDraft().ordering, worldbookOrder: [entryId, entryId] },
    }).success).toBe(false);

    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
    const blobId = `sha256:${'d'.repeat(64)}`;
    const asset = {
      label: 'Snow',
      path: 'assets/snow.webp',
      blobId,
      source: { kind: 'draft_private' as const, privateObjectId: runId, blobId },
    };
    expect(authoringDraftDataSchema.safeParse({
      ...createDraft(),
      assets: {
        [assetId]: asset,
        'asset_01890d57-02d8-7cc1-98a1-123456789abd': asset,
      },
    }).success).toBe(false);
  });
});

describe('Dymod V1 manifest contracts', () => {
  it('bounds release display fields before artifact construction', () => {
    const manifest = createManifest();
    expect(dymodManifestSchemaV1.safeParse({
      ...manifest,
      payload: {
        ...manifest.payload,
        package: {
          ...manifest.payload.package,
          displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
        },
      },
    }).success).toBe(false);
    expect(dymodManifestSchemaV1.safeParse({
      ...manifest,
      payload: {
        ...manifest.payload,
        assets: {
          'asset_01890d57-02d8-7cc1-98a1-123456789abc': {
            label: 'a'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
            path: 'assets/snow.webp',
            blobId: `sha256:${'d'.repeat(64)}`,
          },
        },
      },
    }).success).toBe(false);
  });

});

describe('package local names', () => {
  it('creates a package only with a canonical local name within the creation cap', () => {
    expect(newPackageLocalNameSchema.safeParse('snow_theme').success).toBe(true);
    expect(newPackageLocalNameSchema.safeParse('s'.repeat(
      WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH,
    )).success).toBe(true);
    expect(newPackageLocalNameSchema.safeParse('s'.repeat(
      WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH + 1,
    )).success).toBe(false);
    for (const value of ['Snow', 'snow-theme', '_snow', 'snow__theme']) {
      expect(newPackageLocalNameSchema.safeParse(value).success).toBe(false);
    }
  });

  it('reads stored and released local names without the creation cap', () => {
    const longer = 's'.repeat(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH + 1);
    expect(packageLocalNameSchema.safeParse(longer).success).toBe(true);
    expect(packageLocalNameSchema.safeParse('snow-theme').success).toBe(false);
    const manifest = createManifest();
    const name = `${manifest.payload.package.name.split('.')[0]}.${longer}`;
    expect(dymodManifestSchemaV1.safeParse({
      ...manifest,
      payload: {
        ...manifest.payload,
        package: { ...manifest.payload.package, id: `mod:${name}`, name },
      },
    }).success).toBe(true);
  });
});

describe('package and entry IDs', () => {
  it('keeps the exact package identity grammar', () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const valid = [
      'dlc:daoyuan.snow',
      'dlc:daoyuan.snow_land2',
      `mod:${publisherId}.snow`,
      `mod:${publisherId}.snow_land2`,
    ];
    const invalid = [
      'dlc:daoyuan.Snow',
      'dlc:daoyuan.2snow',
      `mod:${publisherId}.Snow`,
      `mod:pub_v01_${'a'.repeat(32)}.snow`,
      `mod:pub_v1_${'A'.repeat(32)}.snow`,
    ];

    for (const value of valid) {
      expect(packageIdSchemaV1.safeParse(value).success).toBe(true);
    }
    for (const value of invalid) {
      expect(packageIdSchemaV1.safeParse(value).success).toBe(false);
    }
  });

  it('keeps the exact entry identity grammar', () => {
    expect(entryIdSchema.safeParse(
      'entry_01890d57-02d8-7cc1-98a1-123456789abc',
    ).success).toBe(true);
    expect(entryIdSchema.safeParse(
      'entry_01890d57-02d8-4cc1-98a1-123456789abc',
    ).success).toBe(false);
  });
});
