import { describe, expect, it } from 'vitest';

import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';

import {
  localPreviewInstallableAddedEntriesV1,
  localPreviewInstallableAddedEntryV1,
  localPreviewReplacementEntryKindsV1,
} from './release-entries';

const ADDED_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459251';
const PATCH_B_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459262';
const PATCH_A_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459261';

const added = {
  type: 'regex',
  operation: 'add',
  defaultEnabled: true,
  content: { scriptName: 'Added' },
} as unknown as ReleaseDocumentEntry;

const replacement = (type: string) => ({
  type,
  operation: 'replace',
  target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.status_bar' },
  patch: [{ op: 'replace', path: '/replaceString', value: 'x' }],
}) as unknown as ReleaseDocumentEntry;

const entries: Readonly<Record<string, ReleaseDocumentEntry>> = {
  [PATCH_B_ID]: replacement('worldbook'),
  [ADDED_ID]: added,
  [PATCH_A_ID]: replacement('regex'),
};

describe('local preview release entries', () => {
  it('lists only the physical additions a release installs', () => {
    expect(localPreviewInstallableAddedEntriesV1(entries)).toEqual([[ADDED_ID, added]]);
    expect(localPreviewInstallableAddedEntriesV1({ [PATCH_A_ID]: replacement('regex') })).toEqual([]);
  });

  it('never reads a replacement as an installable addition', () => {
    expect(localPreviewInstallableAddedEntryV1(added)).toBe(added);
    expect(localPreviewInstallableAddedEntryV1(replacement('regex'))).toBeUndefined();
    expect(localPreviewInstallableAddedEntryV1(undefined)).toBeUndefined();
  });

  it('names every replacement with its kind by binary entry ID', () => {
    expect(localPreviewReplacementEntryKindsV1(entries)).toEqual([
      [PATCH_A_ID, 'regex'],
      [PATCH_B_ID, 'worldbook'],
    ]);
  });
});
