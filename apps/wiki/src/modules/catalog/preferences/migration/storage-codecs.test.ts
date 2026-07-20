import { describe, expect, it } from 'vitest';
import {
  decodeMigrationDismissedMarker,
  decodeMigrationTimestampMarker,
  encodeMigrationDismissedMarker,
  encodeMigrationTimestampMarker,
  MIGRATION_MARKER_SCHEMA_VERSION,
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
