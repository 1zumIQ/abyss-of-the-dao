import { describe, expect, it } from 'vitest';
import {
  WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
} from '@daoyuan/catalog/embed/protocol/workshop-images';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV1,
  draftSourceImageSchemaV1,
  type AuthoringDraftDataV1,
} from './draft';
import type { WorldbookEntryV1 } from './entries';
import { validateManifestSemanticsV1 } from './manifest-semantic-validation';
import {
  dymodManifestSchemaV1,
  type DymodManifestV1,
} from './manifest';
import {
  reviewFeedbackSchemaV1,
  validationFindingSchemaV1,
  validationLocatorSchemaV1,
  validationReportCodec,
} from './validation';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from './primitives';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const runId = '01890d57-02d8-7cc1-98a1-123456789abc';

function createWorldbookEntry(): WorldbookEntryV1 {
  return {
    id: 7,
    keys: [],
    secondary_keys: [],
    comment: '',
    content: '',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char',
    use_regex: true,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function createDraft(): AuthoringDraftDataV1 {
  return {
    version: '',
    displayName: '',
    summary: '',
    dependencies: { 'daoyuan.core': '' },
    conflicts: {},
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
      worldbookOrder: [entryId],
      regexOrder: [],
      styleOrder: [],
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
    expect(authoringDraftCodec.encode(draft)).toEqual({ schemaVersion: 1, data: draft });
    expect(authoringDraftCodec.decodeJson(authoringDraftCodec.encodeJson(draft))).toEqual({
      schemaVersion: 1,
      data: draft,
    });
  });

  it('strips same-version additions and rejects unknown future versions', () => {
    expect(authoringDraftDataSchemaV1.parse({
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
      schemaVersion: 1,
      data: createDraft(),
    });
    expect(authoringDraftCodec.safeDecode({
      schemaVersion: 2,
      data: createDraft(),
    }).success).toBe(false);
  });

  it('rejects unknown fields throughout nested draft objects', () => {
    expect(authoringDraftDataSchemaV1.safeParse({
      ...createDraft(),
      ordering: {
        ...createDraft().ordering,
        arbitrary: true,
      },
    }).success).toBe(false);

    const worldbook = createWorldbookEntry();
    expect(authoringDraftDataSchemaV1.safeParse({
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
    expect(authoringDraftDataSchemaV1.safeParse({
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
    expect(authoringDraftDataSchemaV1.safeParse(draft).success).toBe(true);
  });

  it('keeps only explicit empty image inputs beyond the upstream metadata contract', () => {
    const boundary = {
      assetId: null,
      theme: 't'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH),
      tags: ['g'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH)],
      comment: 'c'.repeat(WORKSHOP_IMAGE_COMMENT_MAX_LENGTH),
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
      theme: 't'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH + 1),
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
      comment: 'c'.repeat(WORKSHOP_IMAGE_COMMENT_MAX_LENGTH + 1),
    }).success).toBe(false);
  });

  it('uses the same canonical entity name in unfinished drafts and releases', () => {
    const boundary = createDraft();
    const boundaryEntry = boundary.entries[entryId];
    if (!boundaryEntry || boundaryEntry.type === 'regex') {
      throw new TypeError('Expected an entity entry fixture');
    }
    boundaryEntry.content.displayName = '名'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH);
    expect(authoringDraftDataSchemaV1.safeParse(boundary).success).toBe(true);

    for (const displayName of [
      '名'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH + 1),
      'e\u0301',
      '名称\r别名',
    ]) {
      const invalid = structuredClone(boundary);
      const invalidEntry = invalid.entries[entryId];
      if (!invalidEntry || invalidEntry.type === 'regex') {
        throw new TypeError('Expected an entity entry fixture');
      }
      invalidEntry.content.displayName = displayName;
      expect(authoringDraftDataSchemaV1.safeParse(invalid).success).toBe(false);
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
              comment: 'c'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
            },
            images: [],
          },
        },
      },
      additiveDataField: true,
    };
    const parsed = authoringDraftDataSchemaV1.parse(boundary);
    expect(parsed).not.toHaveProperty('additiveDataField');
    expect(parsed).toMatchObject({
      displayName: boundary.displayName,
      summary: boundary.summary,
      entries: boundary.entries,
    });
    expect(authoringDraftDataSchemaV1.safeParse({
      ...boundary,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(authoringDraftDataSchemaV1.safeParse({
      ...boundary,
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(authoringDraftDataSchemaV1.safeParse({
      ...boundary,
      entries: {
        [entryId]: {
          ...boundary.entries[entryId],
          content: {
            ...boundary.entries[entryId].content,
            worldbook: {
              ...boundary.entries[entryId].content.worldbook,
              comment: 'c'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
            },
          },
        },
      },
    }).success).toBe(false);
  });

  it('requires exact content ordering and resolvable stable references', () => {
    expect(authoringDraftDataSchemaV1.safeParse({
      ...createDraft(),
      ordering: { ...createDraft().ordering, worldbookOrder: [] },
    }).success).toBe(false);
    expect(authoringDraftDataSchemaV1.safeParse({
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
    expect(authoringDraftDataSchemaV1.safeParse({
      ...createDraft(),
      assets: {
        [assetId]: asset,
        'asset_01890d57-02d8-7cc1-98a1-123456789abd': asset,
      },
    }).success).toBe(false);
  });
});

describe('Dymod V1 manifest contracts', () => {
  it('accepts a strict manifest and its entry-document closure', () => {
    const manifest = createManifest();
    expect(dymodManifestSchemaV1.safeParse(manifest).success).toBe(true);
    expect(validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    })).toEqual({ success: true, manifest });
  });

  it('rejects release-only unknown fields', () => {
    const invalidManifest = {
      ...createManifest(),
      unsignedMetadata: true,
    };
    expect(dymodManifestSchemaV1.safeParse(invalidManifest).success).toBe(false);
    const result = validateManifestSemanticsV1(invalidManifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.every((finding) => (
        validationFindingSchemaV1.safeParse(finding).success
      ))).toBe(true);
    }
  });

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

  it('reports cross-field identity, default, ordering, and path mismatches together', () => {
    const manifest = createManifest();
    manifest.payload.package.id = `mod:${manifest.payload.package.name}_wrong`;
    manifest.payload.entries[entryId].defaultEnabled = false;
    manifest.payload.entries[entryId].path = 'worldbooks/entry_01890d57-02d8-7cc1-98a1-abcdefabcdef.json';
    manifest.payload.ordering.worldbookOrder = [];

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toEqual(expect.arrayContaining([
        'package_identity_mismatch',
        'entry_path_mismatch',
        'entry_default_mismatch',
        'ordering_invalid',
      ]));
      expect(result.findings.every((finding) => (
        validationFindingSchemaV1.safeParse(finding).success
      ))).toBe(true);
    }
  });

  it('requires asset and blob content identities to agree one-to-one', () => {
    const manifest = createManifest();
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
    const blobId = `sha256:${'d'.repeat(64)}` as const;
    manifest.payload.assets[assetId] = {
      label: 'Snow',
      path: 'assets/snow.webp',
      blobId,
    };
    manifest.payload.blobs.push({
      blobId,
      url: 'https://assets.example.test/snow.webp',
      sha256: 'e'.repeat(64),
      mimeType: 'image/webp',
      width: 512,
      height: 512,
      byteLength: 128,
    });

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toContain('asset_blob_mismatch');
    }
  });

  it('does not accept a blob that has no logical asset', () => {
    const manifest = createManifest();
    const sha256 = 'f'.repeat(64);
    manifest.payload.blobs.push({
      blobId: `sha256:${sha256}`,
      url: 'https://assets.example.test/orphan.webp',
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
    });

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toContain('blob_unreferenced');
    }
  });
});

describe('validation report contracts', () => {
  it('models completed findings separately from infrastructure failure', () => {
    const finding = {
      source: 'validation' as const,
      ruleId: 'entry-schema-v1',
      ruleVersion: '1',
      code: 'invalid_entry',
      severity: 'error' as const,
      message: 'Entry is incomplete',
      locator: {
        area: 'entries' as const,
        target: { kind: 'entry' as const, entryId },
        pointer: '/content',
      },
      relatedLocators: [],
    };
    expect(validationFindingSchemaV1.safeParse(finding).success).toBe(true);

    const report = {
      runId,
      draftId: runId,
      revision: 3,
      snapshotHash: 'c'.repeat(64),
      rulesetVersion: 'workshop-v1',
      status: 'completed' as const,
      findings: [finding],
    };
    expect(validationReportCodec.decode(validationReportCodec.encode(report)).data).toEqual(report);
    expect(validationReportCodec.decode({
      ...validationReportCodec.encode(report),
      extension: true,
      data: { ...report, extension: true },
    })).toEqual(validationReportCodec.encode(report));
    expect(validationReportCodec.safeDecode({
      schemaVersion: 2,
      data: report,
    }).success).toBe(false);
  });

  it('shares coherent locators with explicitly sourced review feedback', () => {
    expect(validationLocatorSchemaV1.safeParse({
      area: 'readme',
      target: { kind: 'entry', entryId },
    }).success).toBe(false);
    expect(reviewFeedbackSchemaV1.safeParse({
      source: 'review',
      feedbackId: runId,
      code: 'review_revision_requested',
      message: 'Clarify this entry',
      locator: {
        area: 'entries',
        target: { kind: 'entry', entryId },
        pointer: '/content',
      },
      relatedLocators: [],
    }).success).toBe(true);
  });
});
