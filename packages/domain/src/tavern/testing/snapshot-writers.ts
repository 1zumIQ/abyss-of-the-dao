import {
  WorkshopTavernSnapshotLimitError,
  workshopTavernSnapshotSchemaV1,
  workshopTavernSnapshotSchemaV2,
  workshopTavernSnapshotSchemaV3,
  workshopTavernSnapshotSchemaV4,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

/**
 * The bytes shipped snapshot writers sent, for tests of the readers that still
 * accept them. The runtime writes only through `encodeWorkshopTavernSnapshotBytes`.
 */

/** The byte ceiling the shipped V1-V4 writers enforced; every reader uses the read limit. */
const SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES = 16 * 1_024 * 1_024;

function snapshotBytes(snapshot: unknown, limit: number = SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES): Uint8Array {
  const bytes = new TextEncoder().encode(canonicalizeJson(snapshot));
  if (bytes.byteLength > limit) throw new WorkshopTavernSnapshotLimitError(limit, bytes.byteLength);
  return bytes;
}

/** V1 had no Envelope. */
export const encodeWorkshopTavernSnapshotBytesV1 = (input: unknown) => (
  snapshotBytes(workshopTavernSnapshotSchemaV1.parse(input))
);

export const encodeWorkshopTavernSnapshotBytesV2 = (input: unknown) => (
  snapshotBytes({ schemaVersion: 2, data: workshopTavernSnapshotSchemaV2.parse(input) })
);

/** V3 kept the V2 data shape; its readers use managed identities instead of display names. */
export const encodeWorkshopTavernSnapshotBytesV3 = (input: unknown) => (
  snapshotBytes({ schemaVersion: 3, data: workshopTavernSnapshotSchemaV2.parse(input) })
);

export const encodeWorkshopTavernSnapshotBytesV4 = (input: unknown) => (
  snapshotBytes({ schemaVersion: 4, data: workshopTavernSnapshotSchemaV3.parse(input) })
);

/** V5 admits the shared host read capacity. */
export const encodeWorkshopTavernSnapshotBytesV5 = (input: unknown) => (
  snapshotBytes({ schemaVersion: 5, data: workshopTavernSnapshotSchemaV3.parse(input) }, WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes)
);

export const encodeWorkshopTavernSnapshotBytesV6 = (input: unknown) => (
  snapshotBytes({ schemaVersion: 6, data: workshopTavernSnapshotSchemaV4.parse(input) }, WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes)
);
