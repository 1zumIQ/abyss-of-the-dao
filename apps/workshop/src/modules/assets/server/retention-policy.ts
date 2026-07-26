import 'server-only';

const HOUR_MS = 60 * 60 * 1_000;
const MINUTE_MS = 60 * 1_000;

export const WORKSHOP_UPLOAD_RETENTION_POLICY_VERSION = 2;

// Production asset maintenance runs every five minutes. The five-hour
// quarantine window leaves one hour inside the six-hour operational target
// for scheduling, bounded retries, and backlog draining.
export const WORKSHOP_QUARANTINE_TTL_MS = 5 * HOUR_MS;

// Canonical WebP deletion is irreversible. Keep a full day of continuously
// observed zero references before the object becomes eligible for GC.
export const WORKSHOP_PRIVATE_IMAGE_ORPHAN_GRACE_MS = 24 * HOUR_MS;

// Once an upload is revoked, the two-minute normalization lease, 45-second Blob
// deadline, and three-minute quiescence fence already bound in-flight writes.
export const WORKSHOP_LATE_WRITE_RECONCILIATION_MS = 30 * MINUTE_MS;

export const WORKSHOP_ABANDONING_IMAGE_QUIESCENCE_MS = 3 * MINUTE_MS;
