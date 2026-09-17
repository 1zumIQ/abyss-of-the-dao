import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  decodeMigrationDismissedMarker,
  decodeMigrationTimestampMarker,
  encodeMigrationDismissedMarker,
  encodeMigrationTimestampMarker,
  MIGRATION_MARKER_SCHEMA_VERSION,
  migrationDismissedStorageCodec,
  migrationTimestampStorageCodec,
} from './storage-codecs';

describe('migration marker storage codecs', () => {
  it('normalizes legacy scalars and writes only current Envelopes', () => {
    const timestamp = '2026-07-02T00:00:00.000Z';

    expect(decodeMigrationTimestampMarker(timestamp)).toBe(timestamp);
    expect(JSON.parse(encodeMigrationTimestampMarker(timestamp))).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: timestamp,
    });
    expect(decodeMigrationDismissedMarker('1')).toBe(true);
    expect(JSON.parse(encodeMigrationDismissedMarker())).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: true,
    });
  });

  it('decodes the shipped legacy scalar and v1 Envelope marker bytes as frozen literals', () => {
    // Frozen bytes of the pre-envelope and v1 envelope localStorage writers.
    const frozenTimestampLegacyBytes = '"2026-07-02T00:00:00.000Z"';
    const frozenTimestampV1Json = '{"schemaVersion":1,"data":"2026-07-02T00:00:00.000Z"}';
    const frozenDismissedScalarLegacyBytes = '"1"';
    const frozenDismissedJsonLegacyBytes = '1';
    const frozenDismissedV1Json = '{"schemaVersion":1,"data":true}';

    expect(decodeFrozenBytes(migrationTimestampStorageCodec, frozenTimestampLegacyBytes)).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: '2026-07-02T00:00:00.000Z',
    });
    expect(decodeFrozenBytes(migrationTimestampStorageCodec, frozenTimestampV1Json)).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: '2026-07-02T00:00:00.000Z',
    });
    expect(decodeFrozenBytes(migrationDismissedStorageCodec, frozenDismissedScalarLegacyBytes)).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: true,
    });
    expect(decodeFrozenBytes(migrationDismissedStorageCodec, frozenDismissedJsonLegacyBytes)).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: true,
    });
    expect(decodeFrozenBytes(migrationDismissedStorageCodec, frozenDismissedV1Json)).toEqual({
      schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
      data: true,
    });
  });

  it('rejects malformed scalars and unsupported future versions', () => {
    expect(decodeMigrationTimestampMarker('not-a-timestamp')).toBeUndefined();
    expect(decodeMigrationDismissedMarker('true')).toBeUndefined();
    expect(decodeMigrationTimestampMarker(JSON.stringify({
      schemaVersion: 2,
      data: '2026-07-02T00:00:00.000Z',
    }))).toBeUndefined();
    expect(decodeMigrationDismissedMarker(JSON.stringify({
      schemaVersion: 2,
      data: true,
    }))).toBeUndefined();
  });
});
