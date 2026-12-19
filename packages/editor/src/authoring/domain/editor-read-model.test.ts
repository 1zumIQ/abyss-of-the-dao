import { describe, expect, it } from 'vitest';


import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';

import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryListSchemaV3,
  workshopAuthoringEntryReadModelCodec,
  workshopAuthoringEntryReadModelSchemaV4,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
} from './editor-read-model';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abf';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const timestamp = '2030-01-01T00:00:00.000Z';

const emptyDraft = authoringDraftDataSchema.parse({
  contentVersion: dymodTestContentVersion,
  openingPresets: {},
  version: '1.0.0',
  displayName: 'Snow',
  summary: '',
  tags: [],
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
  readme: null,
  styles: {},
  assets: {},
});
const draftWithEntry = createDraftEntry(
  emptyDraft,
  { type: 'worldbook', label: 'Snow' },
  {
    entryId: () => entryId,
    regexId: () => '123e4567-e89b-42d3-a456-426614174000',
  },
).draft;
const entry = draftWithEntry.entries[entryId];
if (!entry) throw new Error('Expected the transport fixture entry to exist');

const editor = {
  package: {
    packageRecordId,
    packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    packageType: 'mod' as const,
    slug: 'snow',
    removedAt: null,
  },
  stage: 'draft' as const,
  draft: {
    draftId,
    revision: 7,
    displayName: draftWithEntry.displayName,
    frozen: false,
    updatedAt: timestamp,
  },
  contentSummary: {
    dependencyCount: 0,
    conflictCount: 0,
    entryCount: 1,
    assetCount: 0,
    styleCount: 0,
    hasReadme: false,
  },
  baseRelease: null,
  latestRelease: null,
  validation: null,
  validationUnavailable: false,
  submission: null,
  rejection: null,
  publication: null,
  permissions: {
    canEdit: true,
    canValidate: true,
    canSubmit: false,
    canDeletePackage: true,
    canCreateRejectedRevision: false,
    canCreateNextVersion: false,
    canViewPrivateAssets: true,
  },
};

const transportRoots = [
  [
    'editor shell',
    workshopAuthoringEditorReadModelSchemaV1,
    editor,
  ],
  [
    'basic section',
    workshopAuthoringEditorBasicSchemaV1,
    {
      draftId,
      revision: 7,
      version: '1.0.0',
      displayName: 'Snow',
      summary: '',
      tags: ['story'],
      updatedAt: timestamp,
    },
  ],
  [
    'relations section',
    workshopAuthoringEditorRelationsSchemaV1,
    { draftId, revision: 7, dependencies: {}, conflicts: {} },
  ],
  [
    'entry list',
    workshopAuthoringEntryListSchemaV3,
    { draftId, revision: 7, contentVersion: dymodTestContentVersion, entries: [] },
  ],
  [
    'entry detail',
    workshopAuthoringEntryReadModelSchemaV4,
    { draftId, revision: 7, contentVersion: dymodTestContentVersion, entryId, entry },
  ],
  [
    'README',
    workshopAuthoringReadmeReadModelSchemaV1,
    { draftId, revision: 7, readme: null, byteLength: 0 },
  ],
  [
    'style list',
    workshopAuthoringStyleListSchemaV1,
    { draftId, revision: 7, styles: [] },
  ],
  [
    'style detail',
    workshopAuthoringStyleReadModelSchemaV1,
    { draftId, revision: 7, path: 'assets/theme.css', content: '', byteLength: 0 },
  ],
  [
    'assets',
    workshopAuthoringAssetsReadModelSchemaV1,
    { draftId, revision: 7, assets: [] },
  ],
  [
    'validation findings',
    workshopAuthoringValidationFindingsPageSchemaV1,
    { validationRunId, findings: [], total: 0, nextOffset: null },
  ],
] as const;

describe('Workshop authoring browser transport read models', () => {
  it.each(transportRoots)('strips same-version additions from the %s root', (
    _name,
    schema,
    value,
  ) => {
    expect(schema.parse({ ...value, sameVersionAddition: true })).toEqual(value);
  });

  it('carries no validation state beside unavailable validation evidence', () => {
    const queued = {
      purpose: 'draft_gate',
      validationRunId: '01890d57-02d8-7cc1-98a1-123456789abc',
      revision: 7,
      rulesetVersion: 'authoring-v1',
      matchesDraftRevision: true,
      staleReasons: [],
      isStale: false,
      queuedAt: timestamp,
      status: 'queued',
      canSubmit: false,
    } as const;
    expect(workshopAuthoringEditorReadModelSchemaV1.safeParse({
      ...editor,
      validation: queued,
    }).success).toBe(true);
    expect(workshopAuthoringEditorReadModelSchemaV1.safeParse({
      ...editor,
      validationUnavailable: true,
    }).success).toBe(true);
    expect(workshopAuthoringEditorReadModelSchemaV1.safeParse({
      ...editor,
      validation: queued,
      validationUnavailable: true,
    }).success).toBe(false);
  });

  it('keeps nested package identity and permission partitions strict', () => {
    expect(workshopAuthoringEditorReadModelSchemaV1.safeParse({
      ...editor,
      package: { ...editor.package, sameVersionAddition: true },
    }).success).toBe(false);
    expect(workshopAuthoringEditorReadModelSchemaV1.safeParse({
      ...editor,
      permissions: { ...editor.permissions, sameVersionAddition: true },
    }).success).toBe(false);
  });

  it('bounds asset descriptors by the normalized image limits', () => {
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac2';
    const asset = {
      assetId,
      label: 'Cover',
      path: 'assets/cover.webp',
      source: 'draft_private',
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      height: 1,
      byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: 'a'.repeat(64) },
    };
    const assets = (overrides: Readonly<Record<string, unknown>>) => (
      workshopAuthoringAssetsReadModelSchemaV1.safeParse({
        draftId, revision: 7, assets: [{ ...asset, ...overrides }],
      }).success
    );
    expect(assets({})).toBe(true);
    expect(assets({ width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 })).toBe(false);
    expect(assets({ height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 })).toBe(false);
    expect(assets({ byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 })).toBe(false);
    expect(assets({ mimeType: 'image/png' })).toBe(false);
  });
});

describe('Workshop authoring entry HTTP lineage', () => {
  it('accepts only current entry read envelopes and retains tagged content versions', () => {
    const list = {
      draftId,
      revision: 4,
      contentVersion: dymodTestContentVersion,
      entries: [{ entryId, label: 'Round counter', order: 0, type: 'script', operation: 'add', localId: null }],
    };
    const read = {
      draftId,
      revision: 4,
      contentVersion: dymodTestContentVersion,
      entryId,
      entry: {
        type: 'script',
        operation: 'add',
        name: 'Round counter',
        enabled: false,
        source: {
          kind: 'draft_private',
          privateObjectId: '01890d57-02d8-7cc1-98a1-123456789a01',
          blobId: `sha256:${'a'.repeat(64)}`,
          byteLength: 32,
        },
      },
    };
    expect(workshopAuthoringEntryListCodec.decode({ schemaVersion: 3, data: list }).data).toEqual(list);
    expect(workshopAuthoringEntryReadModelCodec.decode({ schemaVersion: 4, data: read }).data).toEqual(read);
    // V2 lists and V3 reads carried entry-content 2 and 3 entries without operations; open pages refresh.
    for (const schemaVersion of [1, 2, 4]) {
      expect(workshopAuthoringEntryListCodec.safeDecode({ schemaVersion, data: list }).success).toBe(false);
    }
    for (const schemaVersion of [1, 2, 3, 5]) {
      expect(workshopAuthoringEntryReadModelCodec.safeDecode({ schemaVersion, data: read }).success).toBe(false);
    }
    for (const contentVersion of [1, 2, 3, 4, 6]) {
      expect(workshopAuthoringEntryListCodec.safeDecode({
        schemaVersion: 3, data: { ...list, contentVersion },
      }).success).toBe(false);
      expect(workshopAuthoringEntryReadModelCodec.safeDecode({
        schemaVersion: 4, data: { ...read, contentVersion },
      }).success).toBe(false);
    }
    expect(workshopAuthoringEntryListCodec.safeDecode({
      schemaVersion: 3,
      data: { ...list, entries: [{ ...list.entries[0], localId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479' }] },
    }).success).toBe(false);
  });
});
