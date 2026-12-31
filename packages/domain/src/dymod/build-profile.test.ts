import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  DYMOD_ARCHIVE_BUILD_PROFILE_V3,
  DYMOD_ARCHIVE_READER_PROFILE,
  DYMOD_MAX_CSS_FILE_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_MANIFEST_BYTES,
  DYMOD_MAX_README_BYTES,
  DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES,
  DYMOD_ZIP_UNIX_MODE,
  createDymodZipEpochLocalDate,
  dymodArchiveBuildProfileSchema,
  dymodArchiveBuildProfileSchemaV1,
  getDymodEntryByteLimit,
} from './build-profile';

describe('dymod deterministic ZIP profile', () => {
  it('rejects altered and additive profiles', () => {
    expect(dymodArchiveBuildProfileSchemaV1.safeParse({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V1,
      compression: 'deflate',
    }).success).toBe(false);
    expect(dymodArchiveBuildProfileSchemaV1.safeParse({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V1,
      arbitrary: true,
    }).success).toBe(false);
  });

  it('keeps the limits of every profile frozen and the readers on profile v3', () => {
    const MiB = 1024 * 1024;
    // Persisted and hashed in Publication plans and builds: never follow the live capacity.
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits).toEqual({
      maxArtifactBytes: 16 * MiB,
      maxArchiveEntries: 512,
      maxManifestBytes: 2 * MiB,
      maxEntryDocumentBytes: 1 * MiB,
      maxReadmeBytes: 2 * MiB,
      maxCssFileBytes: 512 * 1024,
      maxPayloadFileBytes: 8 * MiB,
      maxTotalUncompressedBytes: 10 * MiB,
      maxEntryPathBytes: 240,
    });
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V2.schemaVersion).toBe(2);
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits).toEqual({
      maxArtifactBytes: 20 * MiB,
      maxArchiveEntries: 512,
      maxManifestBytes: 2 * MiB,
      maxEntryDocumentBytes: 8 * MiB,
      maxReadmeBytes: 2 * MiB,
      maxCssFileBytes: 512 * 1024,
      maxPayloadFileBytes: 16 * MiB,
      maxTotalUncompressedBytes: 18 * MiB,
      maxEntryPathBytes: 240,
    });
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V3.schemaVersion).toBe(3);
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V3.limits).toEqual({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits,
      maxArchiveEntries: 4_608,
      maxManifestBytes: 4 * MiB,
    });
    // The reader bounds are profile v3; changing them needs a new profile version.
    expect(DYMOD_ARCHIVE_READER_PROFILE).toBe(DYMOD_ARCHIVE_BUILD_PROFILE_V3);
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V3.limits).toEqual({
      maxArtifactBytes: WORKSHOP_DYMOD_LIMITS.artifactBytes,
      maxArchiveEntries: WORKSHOP_DYMOD_LIMITS.archiveEntries,
      maxManifestBytes: WORKSHOP_DYMOD_LIMITS.manifestBytes,
      maxEntryDocumentBytes: WORKSHOP_DYMOD_LIMITS.entryDocumentBytes,
      maxReadmeBytes: WORKSHOP_DYMOD_LIMITS.readmeBytes,
      maxCssFileBytes: WORKSHOP_DYMOD_LIMITS.cssBytes,
      maxPayloadFileBytes: WORKSHOP_DYMOD_LIMITS.payloadBytes,
      maxTotalUncompressedBytes: WORKSHOP_DYMOD_LIMITS.totalUncompressedBytes,
      maxEntryPathBytes: WORKSHOP_DYMOD_LIMITS.pathBytes,
    });
  });

  it.each([
    DYMOD_ARCHIVE_BUILD_PROFILE_V1, DYMOD_ARCHIVE_BUILD_PROFILE_V2, DYMOD_ARCHIVE_BUILD_PROFILE_V3,
  ])('reads profile v$schemaVersion with its own limits only', (profile) => {
    // Only the limits and the profile version differ; the ZIP layout is the same.
    expect({ ...profile, schemaVersion: 1, limits: DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits })
      .toEqual(DYMOD_ARCHIVE_BUILD_PROFILE_V1);
    expect(dymodArchiveBuildProfileSchema.parse(profile)).toEqual(profile);
    for (const schemaVersion of [1, 2, 3].filter(version => version !== profile.schemaVersion)) {
      expect(dymodArchiveBuildProfileSchema.safeParse({ ...profile, schemaVersion }).success).toBe(false);
    }
    expect(dymodArchiveBuildProfileSchema.safeParse({
      ...profile, limits: { ...profile.limits, maxReadmeBytes: profile.limits.maxReadmeBytes - 1 },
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
    // Shipped archive contract: every signed .dymod entry is a regular 0644 file.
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
