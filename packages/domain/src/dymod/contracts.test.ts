import { describe, expect, it } from 'vitest';

import {
  normalizeWorkshopReleaseDocument,
  workshopReleaseDocumentEntrySchemaAt,
  workshopReleaseDocumentPersistedSchema,
} from '@daoyuan/domain/dymod/contracts';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const otherPackageId = `mod:pub_v1_${'c'.repeat(32)}.characters`;
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const replacementId = 'entry_018f0000-0000-7000-8000-000000000009';

const regex = {
  id: '00000000-0000-4000-8000-000000000001', scriptName: 'Snow', disabled: false, runOnEdit: false,
  findRegex: 'snow', trimStrings: [], replaceString: 'Snow', placement: [1], substituteRegex: 0,
  minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
};
const addition = { type: 'regex', defaultEnabled: true, content: regex } as const;
const coreReplacement = {
  type: 'regex',
  operation: 'replace',
  target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' },
  patch: [{ op: 'replace', path: '/findRegex', value: 'workshop' }],
} as const;

/** The shipped v1 document: entry-content 1, entries without operations. */
const documentV1 = {
  schemaVersion: 1,
  package: { type: 'mod', id: packageId, name: `${publisherId}.snow`, version: '1.0.0', displayName: 'Snow', publisherId },
  summary: 'A snow package',
  tags: ['story'],
  artifact: { sha256: 'b'.repeat(64), byteLength: 1_024, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
  dependencies: { 'daoyuan.core': '>=5.6.0 <6.0.0' },
  conflicts: {},
  entries: { [entryId]: addition },
  ordering: { worldbookOrder: [], regexOrder: [entryId], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
} as const;

function documentAt(
  schemaVersion: 3 | 4,
  contentVersion: 1 | 2 | 3 | 4,
  overrides: Readonly<{ dependencies?: Record<string, string>; entries?: object; regexOrder?: readonly string[] }> = {},
) {
  return {
    ...documentV1,
    schemaVersion,
    contentVersion,
    dependencies: overrides.dependencies ?? documentV1.dependencies,
    openingPresets: {},
    entries: overrides.entries ?? (contentVersion === 4
      ? { [entryId]: { ...addition, operation: 'add' }, [replacementId]: coreReplacement }
      : documentV1.entries),
    ordering: {
      ...documentV1.ordering,
      regexOrder: overrides.regexOrder ?? [entryId],
      openingPresetOrder: [],
      ...(contentVersion === 1 ? {} : { scriptOrder: [] }),
    },
  };
}

describe('signed ReleaseDocument entry operations', () => {
  it.each([3, 4] as const)('admits a v%i document of entry-content 4 that holds a replacement', (schemaVersion) => {
    const parsed = workshopReleaseDocumentPersistedSchema.parse(documentAt(schemaVersion, 4));

    expect(normalizeWorkshopReleaseDocument(parsed).entries[replacementId]).toEqual(coreReplacement);
  });

  it('requires a direct dependency on the replacement target owner', () => {
    const entries = {
      [entryId]: { ...addition, operation: 'add' },
      [replacementId]: { ...coreReplacement, target: { packageId: otherPackageId, entryId } },
    };

    expect(zodIssuesThrownBy(() => workshopReleaseDocumentPersistedSchema.parse(documentAt(4, 4, { entries }))))
      .toContainEqual(zodIssue(['entries', replacementId, 'target', 'packageId'], 'custom'));
    expect(workshopReleaseDocumentPersistedSchema.safeParse(documentAt(4, 4, {
      entries,
      dependencies: { ...documentV1.dependencies, [otherPackageId]: '^1.0.0' },
    })).success).toBe(true);
  });

  it('rejects a replacement of the package\'s own entry', () => {
    const entries = {
      [entryId]: { ...addition, operation: 'add' },
      [replacementId]: { ...coreReplacement, target: { packageId, entryId } },
    };

    expect(zodIssuesThrownBy(() => workshopReleaseDocumentPersistedSchema.parse(documentAt(4, 4, { entries }))))
      .toContainEqual(zodIssue(['entries', replacementId, 'target', 'packageId'], 'custom'));
  });

  it('gives a replacement no ordering slot', () => {
    expect(zodIssuesThrownBy(() => workshopReleaseDocumentPersistedSchema.parse(
      documentAt(4, 4, { regexOrder: [entryId, replacementId] }),
    ))).toContainEqual(zodIssue(['ordering', 'regexOrder'], 'custom'));
  });

  it('restates no default switch for a replacement', () => {
    const schema = workshopReleaseDocumentEntrySchemaAt(4);

    expect(schema.safeParse(coreReplacement).success).toBe(true);
    expect(schema.safeParse({ ...coreReplacement, defaultEnabled: true }).success).toBe(false);
    expect(schema.safeParse({ ...addition, operation: 'add', defaultEnabled: false }).success).toBe(false);
  });

  it.each([
    ['v1', documentV1],
    ['v3 at entry-content 1', documentAt(3, 1)],
    ['v4 at entry-content 3', documentAt(4, 3)],
  ] as const)('reads every entry of a %s document as an addition', (_case, document) => {
    const normalized = normalizeWorkshopReleaseDocument(workshopReleaseDocumentPersistedSchema.parse(document));

    expect(normalized.entries[entryId]).toEqual({ ...addition, operation: 'add' });
  });

  it.each([1, 2, 3] as const)('never admits an operation in an entry-content %i document', (contentVersion) => {
    expect(workshopReleaseDocumentPersistedSchema.safeParse(documentAt(4, contentVersion, {
      entries: { [entryId]: { ...addition, operation: 'add' } },
    })).success).toBe(false);
  });
});
