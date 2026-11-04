import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content';

import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryListSchemaV2,
  workshopAuthoringEntryReadModelCodec,
  workshopAuthoringEntryReadModelSchemaV2,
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
    workshopAuthoringEntryListSchemaV2,
    { draftId, revision: 7, contentVersion: dymodTestContentVersion, entries: [] },
  ],
  [
    'entry detail',
    workshopAuthoringEntryReadModelSchemaV2,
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

describe('Workshop authoring entry HTTP lineage', () => {
  const regexBody = '{"id":"f47ac10b-58cc-4372-a567-0e02b2c3d479","scriptName":"Tidy","disabled":false,"runOnEdit":false,"findRegex":"/\\\\s+/g","trimStrings":[],"replaceString":" ","placement":[2],"substituteRegex":0,"minDepth":null,"maxDepth":null,"markdownOnly":false,"promptOnly":false}';
  const frozenListV1 = `{"schemaVersion":1,"data":{"draftId":"${draftId}","revision":3,"entries":[{"entryId":"${entryId}","label":"Tidy","order":0,"type":"regex","localId":"f47ac10b-58cc-4372-a567-0e02b2c3d479"}]}}`;
  const frozenReadV1 = `{"schemaVersion":1,"data":{"draftId":"${draftId}","revision":3,"entryId":"${entryId}","entry":{"type":"regex","content":${regexBody}}}}`;
  const script = {
    name: 'Round counter',
    enabled: false,
    content: 'export const rounds = 0;',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
  };

  it('reads shipped v1 entry responses unchanged as entry-content 1', () => {
    const list = decodeFrozenBytes(workshopAuthoringEntryListCodec, frozenListV1);
    expect(list).toEqual({
      schemaVersion: 2,
      data: {
        draftId,
        revision: 3,
        contentVersion: 1,
        entries: [{
          entryId, label: 'Tidy', order: 0, type: 'regex', localId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
        }],
      },
    });
    const read = decodeFrozenBytes(workshopAuthoringEntryReadModelCodec, frozenReadV1);
    expect(read.schemaVersion).toBe(3);
    expect(read.data.contentVersion).toBe(1);
    expect(read.data.entry).toMatchObject({ type: 'regex', content: { scriptName: 'Tidy', findRegex: '/\\s+/g' } });
  });

  it('admits script entries only in v2 at entry-content 2 and rejects future versions', () => {
    const list = {
      draftId,
      revision: 4,
      contentVersion: dymodTestContentVersion,
      entries: [{ entryId, label: 'Round counter', order: 0, type: 'script', localId: null }],
    };
    const read = { draftId, revision: 4, contentVersion: dymodTestContentVersion, entryId, entry: { type: 'script', content: script } };
    expect(workshopAuthoringEntryListCodec.decode({ schemaVersion: 2, data: list }).data).toEqual(list);
    expect(workshopAuthoringEntryReadModelCodec.decode({ schemaVersion: 2, data: read }).data).toEqual(read);
    for (const schemaVersion of [1, 3]) {
      expect(workshopAuthoringEntryListCodec.safeDecode({ schemaVersion, data: list }).success).toBe(false);
    }
    // V3 reads hold Regex/script references, never inline bodies.
    for (const schemaVersion of [1, 3, 4]) {
      expect(workshopAuthoringEntryReadModelCodec.safeDecode({ schemaVersion, data: read }).success).toBe(false);
    }
    for (const contentVersion of [1, 3]) {
      expect(workshopAuthoringEntryListCodec.safeDecode({
        schemaVersion: 2, data: { ...list, contentVersion },
      }).success).toBe(false);
      expect(workshopAuthoringEntryReadModelCodec.safeDecode({
        schemaVersion: 2, data: { ...read, contentVersion },
      }).success).toBe(false);
    }
    expect(workshopAuthoringEntryListCodec.safeDecode({
      schemaVersion: 2,
      data: { ...list, entries: [{ ...list.entries[0], localId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479' }] },
    }).success).toBe(false);
  });
});
