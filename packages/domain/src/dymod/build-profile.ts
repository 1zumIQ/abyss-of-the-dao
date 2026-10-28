import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodEntryDocumentPathSchemaAt,
} from '@daoyuan/domain/dymod/contracts';
import { z } from 'zod';

const DymodArchiveBuildProfileSchemaVersion = 1 as const;

export const DYMOD_MAX_ARTIFACT_BYTES = WORKSHOP_DYMOD_LIMITS.artifactBytes;
export const DYMOD_MAX_ARCHIVE_ENTRIES = WORKSHOP_DYMOD_LIMITS.archiveEntries;
export const DYMOD_MAX_MANIFEST_BYTES = WORKSHOP_DYMOD_LIMITS.manifestBytes;
export const DYMOD_MAX_ENTRY_DOCUMENT_BYTES = WORKSHOP_DYMOD_LIMITS.entryDocumentBytes;
export const DYMOD_MAX_README_BYTES = WORKSHOP_DYMOD_LIMITS.readmeBytes;
export const DYMOD_MAX_CSS_FILE_BYTES = WORKSHOP_DYMOD_LIMITS.cssBytes;
export const DYMOD_MAX_PAYLOAD_FILE_BYTES = WORKSHOP_DYMOD_LIMITS.payloadBytes;
const DYMOD_MAX_TOTAL_UNCOMPRESSED_BYTES = WORKSHOP_DYMOD_LIMITS.totalUncompressedBytes;
const DYMOD_MAX_ENTRY_PATH_BYTES = WORKSHOP_DYMOD_LIMITS.pathBytes;

const DYMOD_ZIP_VERSION_NEEDED = 10;
const DYMOD_ZIP_VERSION_MADE_BY = 0x0314;
export const DYMOD_ZIP_UNIX_MODE = 0o100644;
export const DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES = DYMOD_ZIP_UNIX_MODE * 0x10000;

const dymodArchiveLimitsSchemaV1 = z.strictObject({
  maxArtifactBytes: z.literal(DYMOD_MAX_ARTIFACT_BYTES),
  maxArchiveEntries: z.literal(DYMOD_MAX_ARCHIVE_ENTRIES),
  maxManifestBytes: z.literal(DYMOD_MAX_MANIFEST_BYTES),
  maxEntryDocumentBytes: z.literal(DYMOD_MAX_ENTRY_DOCUMENT_BYTES),
  maxReadmeBytes: z.literal(DYMOD_MAX_README_BYTES),
  maxCssFileBytes: z.literal(DYMOD_MAX_CSS_FILE_BYTES),
  maxPayloadFileBytes: z.literal(DYMOD_MAX_PAYLOAD_FILE_BYTES),
  maxTotalUncompressedBytes: z.literal(DYMOD_MAX_TOTAL_UNCOMPRESSED_BYTES),
  maxEntryPathBytes: z.literal(DYMOD_MAX_ENTRY_PATH_BYTES),
});

export const dymodArchiveBuildProfileSchemaV1 = z.strictObject({
  schemaVersion: z.literal(DymodArchiveBuildProfileSchemaVersion),
  container: z.literal('zip'),
  compression: z.literal('store'),
  compressionMethod: z.literal(0),
  entryOrder: z.literal('manifest_first_then_payload_files_utf8_lexicographic'),
  includeDirectoryEntries: z.literal(false),
  timestamp: z.strictObject({
    year: z.literal(1980),
    monthIndex: z.literal(0),
    day: z.literal(1),
    hours: z.literal(0),
    minutes: z.literal(0),
    seconds: z.literal(0),
    milliseconds: z.literal(0),
    interpretation: z.literal('local'),
  }),
  versionNeededToExtract: z.literal(DYMOD_ZIP_VERSION_NEEDED),
  versionMadeBy: z.literal(DYMOD_ZIP_VERSION_MADE_BY),
  unixMode: z.literal(DYMOD_ZIP_UNIX_MODE),
  externalFileAttributes: z.literal(DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES),
  internalFileAttributes: z.literal(0),
  utf8Flag: z.literal(true),
  zip64: z.literal(false),
  dataDescriptor: z.literal(false),
  encrypted: z.literal(false),
  splitArchive: z.literal(false),
  extraFields: z.literal('forbidden'),
  archiveComment: z.literal(''),
  entryComment: z.literal(''),
  prependedData: z.literal('forbidden'),
  appendedData: z.literal('forbidden'),
  limits: dymodArchiveLimitsSchemaV1,
});

type DymodArchiveBuildProfileV1 = z.infer<
  typeof dymodArchiveBuildProfileSchemaV1
>;

export const DYMOD_ARCHIVE_BUILD_PROFILE_V1: DymodArchiveBuildProfileV1 = Object.freeze({
  schemaVersion: DymodArchiveBuildProfileSchemaVersion,
  container: 'zip',
  compression: 'store',
  compressionMethod: 0,
  entryOrder: 'manifest_first_then_payload_files_utf8_lexicographic',
  includeDirectoryEntries: false,
  timestamp: Object.freeze({
    year: 1980,
    monthIndex: 0,
    day: 1,
    hours: 0,
    minutes: 0,
    seconds: 0,
    milliseconds: 0,
    interpretation: 'local',
  }),
  versionNeededToExtract: DYMOD_ZIP_VERSION_NEEDED,
  versionMadeBy: DYMOD_ZIP_VERSION_MADE_BY,
  unixMode: DYMOD_ZIP_UNIX_MODE,
  externalFileAttributes: DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES,
  internalFileAttributes: 0,
  utf8Flag: true,
  zip64: false,
  dataDescriptor: false,
  encrypted: false,
  splitArchive: false,
  extraFields: 'forbidden',
  archiveComment: '',
  entryComment: '',
  prependedData: 'forbidden',
  appendedData: 'forbidden',
  limits: Object.freeze({
    maxArtifactBytes: DYMOD_MAX_ARTIFACT_BYTES,
    maxArchiveEntries: DYMOD_MAX_ARCHIVE_ENTRIES,
    maxManifestBytes: DYMOD_MAX_MANIFEST_BYTES,
    maxEntryDocumentBytes: DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
    maxReadmeBytes: DYMOD_MAX_README_BYTES,
    maxCssFileBytes: DYMOD_MAX_CSS_FILE_BYTES,
    maxPayloadFileBytes: DYMOD_MAX_PAYLOAD_FILE_BYTES,
    maxTotalUncompressedBytes: DYMOD_MAX_TOTAL_UNCOMPRESSED_BYTES,
    maxEntryPathBytes: DYMOD_MAX_ENTRY_PATH_BYTES,
  }),
});

export function createDymodZipEpochLocalDate(): Date {
  return new Date(1980, 0, 1, 0, 0, 0, 0);
}

export function getDymodEntryByteLimit(path: string): number | undefined {
  if (path === 'manifest.json') return DYMOD_MAX_MANIFEST_BYTES;
  if (path === 'README.md') return DYMOD_MAX_README_BYTES;
  if (/^assets\/[a-z][a-z0-9_-]*\.css$/.test(path)) return DYMOD_MAX_CSS_FILE_BYTES;
  // Earlier versions' paths are a subset; the signed manifest admits paths.
  if (workshopDymodEntryDocumentPathSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).safeParse(path).success) {
    return DYMOD_MAX_ENTRY_DOCUMENT_BYTES;
  }
  return undefined;
}
