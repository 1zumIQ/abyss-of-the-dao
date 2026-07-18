import { describe, expect, it } from '@jest/globals';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_MAX_CSS_FILE_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_MANIFEST_BYTES,
  DYMOD_MAX_README_BYTES,
  DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES,
  DYMOD_ZIP_UNIX_MODE,
  createDymodZipEpochLocalDate,
  dymodArchiveBuildProfileSchemaV1,
  getDymodEntryByteLimit,
} from './build-profile';

describe('dymod deterministic ZIP profile', () => {
  it('is a strict, executable STORE-only profile', () => {
    expect(dymodArchiveBuildProfileSchemaV1.parse(DYMOD_ARCHIVE_BUILD_PROFILE_V1))
      .toEqual(DYMOD_ARCHIVE_BUILD_PROFILE_V1);
    expect(dymodArchiveBuildProfileSchemaV1.safeParse({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V1,
      compression: 'deflate',
    }).success).toBe(false);
    expect(dymodArchiveBuildProfileSchemaV1.safeParse({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V1,
      arbitrary: true,
    }).success).toBe(false);
  });

  it('pins regular-file metadata without relying on process timezone', () => {
    const timestamp = createDymodZipEpochLocalDate();
    expect([
      timestamp.getFullYear(),
      timestamp.getMonth(),
      timestamp.getDate(),
      timestamp.getHours(),
      timestamp.getMinutes(),
      timestamp.getSeconds(),
      timestamp.getMilliseconds(),
    ]).toEqual([1980, 0, 1, 0, 0, 0, 0]);
    expect(DYMOD_ZIP_UNIX_MODE).toBe(0o100644);
    expect(DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES).toBe(0o100644 * 0x10000);
  });

  it('applies path-aware entry byte limits', () => {
    expect(getDymodEntryByteLimit('manifest.json')).toBe(DYMOD_MAX_MANIFEST_BYTES);
    expect(getDymodEntryByteLimit('README.md')).toBe(DYMOD_MAX_README_BYTES);
    expect(getDymodEntryByteLimit('assets/theme.css')).toBe(DYMOD_MAX_CSS_FILE_BYTES);
    expect(getDymodEntryByteLimit(
      'worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json',
    )).toBe(DYMOD_MAX_ENTRY_DOCUMENT_BYTES);
    expect(getDymodEntryByteLimit('worldbooks/entry_bad.json')).toBeUndefined();
    expect(getDymodEntryByteLimit('assets/image.webp')).toBeUndefined();
  });
});
