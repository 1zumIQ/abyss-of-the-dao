import { describe, expect, it } from 'vitest';

import { authoringDraftDataSchemaV2 } from '@daoyuan/domain/mod-content';

import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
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

const emptyDraft = authoringDraftDataSchemaV2.parse({
  openingPresets: {},
  version: '1.0.0',
  displayName: 'Snow',
  summary: '',
  tags: [],
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [] },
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
    workshopAuthoringEntryListSchemaV1,
    { draftId, revision: 7, entries: [] },
  ],
  [
    'entry detail',
    workshopAuthoringEntryReadModelSchemaV1,
    { draftId, revision: 7, entryId, entry },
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
});
