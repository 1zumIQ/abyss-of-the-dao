import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodEntryDocumentPathSchemaAt,
} from '@daoyuan/domain/dymod/contracts';
import { stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import * as z from 'zod';

const DymodArchiveBuildProfileSchemaVersionV1 = 1 as const;
const DymodArchiveBuildProfileSchemaVersionV2 = 2 as const;

export const DYMOD_MAX_ARTIFACT_BYTES = WORKSHOP_DYMOD_LIMITS.artifactBytes;
export const DYMOD_MAX_ARCHIVE_ENTRIES = WORKSHOP_DYMOD_LIMITS.archiveEntries;
export const DYMOD_MAX_MANIFEST_BYTES = WORKSHOP_DYMOD_LIMITS.manifestBytes;
export const DYMOD_MAX_ENTRY_DOCUMENT_BYTES = WORKSHOP_DYMOD_LIMITS.entryDocumentBytes;
export const DYMOD_MAX_README_BYTES = WORKSHOP_DYMOD_LIMITS.readmeBytes;
export const DYMOD_MAX_CSS_FILE_BYTES = WORKSHOP_DYMOD_LIMITS.cssBytes;

/** The byte length every descriptor of a signed `.dymod` artifact admits. */
export const dymodArtifactByteLengthSchema = z.number().int().positive()
  .max(DYMOD_MAX_ARTIFACT_BYTES).safe();

/**
 * The limits recorded by shipped archive profile v1. They are persisted and
 * hashed inside Publication plans and builds, so they are literals here and
 * never follow `WORKSHOP_DYMOD_LIMITS`.
 */
const DYMOD_ARCHIVE_LIMITS_V1 = Object.freeze({
  maxArtifactBytes: 16 * 1024 * 1024,
  maxArchiveEntries: 512,
  maxManifestBytes: 2 * 1024 * 1024,
  maxEntryDocumentBytes: 1024 * 1024,
  maxReadmeBytes: 2 * 1024 * 1024,
  maxCssFileBytes: 512 * 1024,
  maxPayloadFileBytes: 8 * 1024 * 1024,
  maxTotalUncompressedBytes: 10 * 1024 * 1024,
  maxEntryPathBytes: 240,
} as const);

/**
 * The limits recorded by archive profile v2, frozen like v1 once a plan
 * records them. They equal the current reader bounds in `WORKSHOP_DYMOD_LIMITS`;
 * changing those requires a new profile version instead of editing these.
 */
const DYMOD_ARCHIVE_LIMITS_V2 = Object.freeze({
  maxArtifactBytes: 20 * 1024 * 1024,
  maxArchiveEntries: 512,
  maxManifestBytes: 2 * 1024 * 1024,
  maxEntryDocumentBytes: 8 * 1024 * 1024,
  maxReadmeBytes: 2 * 1024 * 1024,
  maxCssFileBytes: 512 * 1024,
  maxPayloadFileBytes: 16 * 1024 * 1024,
  maxTotalUncompressedBytes: 18 * 1024 * 1024,
  maxEntryPathBytes: 240,
} as const);

const DYMOD_ZIP_VERSION_NEEDED = 10;
const DYMOD_ZIP_VERSION_MADE_BY = 0x0314;
export const DYMOD_ZIP_UNIX_MODE = 0o100644;
export const DYMOD_ZIP_EXTERNAL_FILE_ATTRIBUTES = DYMOD_ZIP_UNIX_MODE * 0x10000;

const dymodArchiveLimitsSchemaV1 = z.strictObject({
  maxArtifactBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxArtifactBytes),
  maxArchiveEntries: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxArchiveEntries),
  maxManifestBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxManifestBytes),
  maxEntryDocumentBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxEntryDocumentBytes),
  maxReadmeBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxReadmeBytes),
  maxCssFileBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxCssFileBytes),
  maxPayloadFileBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxPayloadFileBytes),
  maxTotalUncompressedBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxTotalUncompressedBytes),
  maxEntryPathBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V1.maxEntryPathBytes),
});

const dymodArchiveLimitsSchemaV2 = z.strictObject({
  maxArtifactBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxArtifactBytes),
  maxArchiveEntries: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxArchiveEntries),
  maxManifestBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxManifestBytes),
  maxEntryDocumentBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxEntryDocumentBytes),
  maxReadmeBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxReadmeBytes),
  maxCssFileBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxCssFileBytes),
  maxPayloadFileBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxPayloadFileBytes),
  maxTotalUncompressedBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxTotalUncompressedBytes),
  maxEntryPathBytes: z.literal(DYMOD_ARCHIVE_LIMITS_V2.maxEntryPathBytes),
});

export const dymodArchiveBuildProfileSchemaV1 = z.strictObject({
  schemaVersion: z.literal(DymodArchiveBuildProfileSchemaVersionV1),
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
  schemaVersion: DymodArchiveBuildProfileSchemaVersionV1,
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
  limits: DYMOD_ARCHIVE_LIMITS_V1,
});

/** Profile v2 records the current limits; everything else is profile v1's. */
export const dymodArchiveBuildProfileSchemaV2 = dymodArchiveBuildProfileSchemaV1.extend({
  schemaVersion: z.literal(DymodArchiveBuildProfileSchemaVersionV2),
  limits: dymodArchiveLimitsSchemaV2,
});

/** Shipped and current archive profiles a persisted Publication plan may freeze. */
export const dymodArchiveBuildProfileSchema = z.discriminatedUnion('schemaVersion', [
  dymodArchiveBuildProfileSchemaV1,
  dymodArchiveBuildProfileSchemaV2,
]);

type DymodArchiveBuildProfileV2 = z.infer<typeof dymodArchiveBuildProfileSchemaV2>;
type DymodArchiveBuildProfile = z.infer<typeof dymodArchiveBuildProfileSchema>;

/**
 * The profile every archive reader enforces. Only the limits differ from v1;
 * the ZIP layout and bytes of an archive are unchanged.
 */
export const DYMOD_ARCHIVE_BUILD_PROFILE_V2: DymodArchiveBuildProfileV2 = Object.freeze({
  ...DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  schemaVersion: DymodArchiveBuildProfileSchemaVersionV2,
  limits: DYMOD_ARCHIVE_LIMITS_V2,
});

/** @alias
 * The archive profile whose limits the content compiler enforces and new
 * Publication plans freeze. Readers already admit profile v2; writers move to
 * it only in the writer step of the script capacity rollout, after the Scripts
 * release that reads it (`docs/compose/spec/workshop-content-capacities.md`).
 */
export const DYMOD_ARCHIVE_WRITER_PROFILE: DymodArchiveBuildProfile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;

export function createDymodZipEpochLocalDate(): Date {
  return new Date(1980, 0, 1, 0, 0, 0, 0);
}

const entryDocumentPath = workshopDymodEntryDocumentPathSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

export function isDymodArchiveEntryDocumentPath(path: string): boolean {
  return entryDocumentPath.safeParse(path).success;
}

/** The byte limit of an archive path, or undefined for a path no archive holds. Readers use the default limits. */
export function getDymodEntryByteLimit(
  path: string,
  limits: Pick<typeof DYMOD_ARCHIVE_LIMITS_V2, 'maxManifestBytes' | 'maxReadmeBytes' | 'maxCssFileBytes' | 'maxEntryDocumentBytes'>
  = DYMOD_ARCHIVE_LIMITS_V2,
): number | undefined {
  if (path === 'manifest.json') return limits.maxManifestBytes;
  if (path === 'README.md') return limits.maxReadmeBytes;
  if (stylePathSchemaV1.safeParse(path).success) return limits.maxCssFileBytes;
  // Earlier versions' paths are a subset; the signed manifest admits paths.
  if (isDymodArchiveEntryDocumentPath(path)) return limits.maxEntryDocumentBytes;
  return undefined;
}
