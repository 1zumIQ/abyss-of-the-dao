import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  boundedIdentifierSchema,
  lowercaseUuidV4Schema,
  nonNegativeSafeIntegerSchema,
  positiveSafeIntegerSchema,
  workshopTavernSnapshotNoticeCodeSchema,
} from './host-primitives';

// The preview session handles action progress and failures before it needs the host's snapshot and plan codecs.
export const workshopTavernApplyPhaseSchemaV1 = z.enum([
  'preflight',
  'mutating',
  'verifying',
]);

export type WorkshopTavernApplyPhaseV1 = z.infer<
  typeof workshopTavernApplyPhaseSchemaV1
>;

export function isWorkshopTavernApplyPhaseDismissible(
  phase: WorkshopTavernApplyPhaseV1,
): boolean {
  return phase === 'preflight';
}

/** Optional one-shot port transferred with apply-prepared. It grants no business capability. */
export const workshopTavernImportSettledCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.strictObject({ type: z.literal('import-settled') }),
});

export const workshopTavernFailureDiagnosticSchemaV1 = z.strictObject({
  stage: z.enum([
    'character-session',
    'ownership-scan',
    'content-projection',
    'action-input',
    'artifact-verification',
    'apply-preflight',
    'apply-write',
    'apply-readback',
    'apply-final-verification',
  ]),
  field: z.enum([
    'character-id',
    'card-name',
    'worldbook-bindings',
    'worldbook-names',
    'worldbook-control-entry',
    'worldbook-entry',
    'worldbook-entry.strategy.keys-secondary.logic',
    'character-regex',
    'character-regex.identity',
    'character-regex.placement',
    'character-regex.find-regex',
    'character-regex.replace-string',
    'character-regex.substitute-mode',
    'character-regex.depth',
    'plan',
    'registry-snapshot',
    'artifacts',
    'snapshot',
    'worldbook',
    'regexes',
  ]).optional(),
  reason: z.enum([
    'size-limit-exceeded',
  ]).optional(),
}).superRefine((diagnostic, context) => {
  if (
    diagnostic.reason === 'size-limit-exceeded'
    && diagnostic.field !== 'character-regex.find-regex'
    && diagnostic.field !== 'character-regex.replace-string'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'Expected a Regex text field for the size-limit reason',
    });
  }
});

/** Host v6 expands diagnostics; shipped v1-v5 keep their strict vocabulary. */
export const workshopTavernFailureDiagnosticSchemaV2 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV1.shape,
  stage: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV1.shape.stage.options,
    'snapshot-encoding',
    'plan-validation',
    'target-materialization',
  ]),
  reason: z.enum([
    'size-limit-exceeded',
    'schema-invalid',
    'host-capability-unavailable',
    'host-request-failed',
    'host-http-error',
    'host-response-invalid',
    'host-json-invalid',
    'host-operation-timeout',
    'worldbook-binding-missing',
    'worldbook-missing',
    'worldbook-name-duplicate',
    'worldbook-response-invalid',
    'worldbook-entry-invalid',
    'settings-response-invalid',
    'settings-json-invalid',
    'character-binding-record-duplicate',
    'character-bindings-invalid',
    'character-bindings-unsynchronized',
    'character-changed',
    'character-unavailable',
    'character-response-invalid',
    'snapshot-unavailable',
    'target-not-writable',
    'artifact-invalid',
    'CRYPTO_UNAVAILABLE',
    'CRYPTO_ALGORITHM_UNSUPPORTED',
    'CRYPTO_OPERATION_FAILED',
    'unexpected-error',
  ]).optional(),
  providerStatus: z.number().int().min(100).max(599).optional(),
});

/**
 * Host v7 names each concrete target-materialization and final-readback
 * rejection, the readback slot, and the affected package entry when known.
 */
export const workshopTavernFailureDiagnosticSchemaV3 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV2.shape,
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV1.shape.field.unwrap().options,
    'primary-worldbooks',
    'snapshot-blocked',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV2.shape.reason.unwrap().options,
    'target-worldbook-entry-not-writable',
    'target-bindings-not-writable',
    'regex-id-allocation-exhausted',
    'worldbook-uid-exhausted',
    'source-regex-ledger-mismatch',
    'source-regex-ledger-id-absent',
    'source-worldbook-ledger-mismatch',
    'source-marker-package-unverified',
    'source-marker-regex-mismatch',
    'source-marker-worldbook-mismatch',
    'source-marker-kind-mismatch',
    'source-marker-regex-uncovered',
    'source-marker-worldbook-uncovered',
    'preserved-regex-unavailable',
    'preserved-worldbook-unavailable',
    'preserved-regex-ledger-mismatch',
    'target-regex-id-unavailable',
    'target-regex-id-duplicate',
    'target-regex-local-collision',
    'signed-regex-body-unavailable',
    'signed-worldbook-body-unavailable',
    'readback-mismatch',
    'readback-uncomparable',
    'readback-unreadable',
    'session-closed',
    'session-reloaded',
  ]).optional(),
  packageId: boundedIdentifierSchema.optional(),
  entryId: boundedIdentifierSchema.optional(),
});

/**
 * Host v9 names the current character's Tavern Helper script collection, its
 * materialization rejections and the host-synchronization failures around it,
 * including a character Regex collection that differs from the saved card,
 * and the installation maintenance stage with its inspection and repair
 * rejections.
 */
export const workshopTavernFailureDiagnosticSchemaV4 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV3.shape,
  stage: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.stage.options,
    'installation-maintenance',
  ]),
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.field.unwrap().options,
    'character-scripts',
    'inspection',
    'repair-selection',
    'repair-target',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV3.shape.reason.unwrap().options,
    'character-scripts-unsynchronized',
    'character-regexes-unsynchronized',
    'target-scripts-not-writable',
    'script-id-allocation-exhausted',
    'source-script-ledger-mismatch',
    'source-script-uncovered',
    'preserved-script-unavailable',
    'signed-script-body-unavailable',
    'inspection-expired',
    'repair-unsupported',
    'repair-postcondition',
  ]).optional(),
});

/**
 * Host v10 names the owner comparison that refused a write before anything
 * was submitted: a host working copy that differs from the admitted document,
 * a target to create that already exists, or a stored target that changed.
 * `conflict-unclassified` is a refusal from an owner released before it
 * named its comparison.
 */
export const workshopTavernFailureDiagnosticSchemaV5 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV4.shape,
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV4.shape.reason.unwrap().options,
    'conflict-cache-diverged',
    'conflict-target-exists',
    'conflict-target-changed',
    'conflict-unclassified',
  ]).optional(),
});

/**
 * Host v11 names a script write refused because the installed Tavern Helper
 * keys character scripts by display name (before 4.11.0) and another
 * character shares this one's name, so its save could reach the namesake.
 */
export const workshopTavernFailureDiagnosticSchemaV6 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV5.shape,
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV5.shape.reason.unwrap().options,
    'character-scripts-namesake',
  ]).optional(),
});

/**
 * Host v12 names why an in-place replacement blocked a plan before any
 * write: a target the exact selected owner lacks, an original the host
 * cannot obtain from registered card source or verified release content, a
 * patch that fails on its own, valid patches that cannot coexist, an expected
 * content that differs from the one the plan was reviewed with, and a plan of
 * an earlier frame that has no current form.
 */
export const workshopTavernFailureDiagnosticSchemaV7 = z.strictObject({
  ...workshopTavernFailureDiagnosticSchemaV6.shape,
  field: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV6.shape.field.unwrap().options,
    'replacements',
  ]).optional(),
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV6.shape.reason.unwrap().options,
    'replacement-target-unavailable',
    'replacement-original-unavailable',
    'replacement-patch-invalid',
    'replacement-conflict',
    'replacement-content-mismatch',
    'plan-unsupported',
  ]).optional(),
});

/**
 * Host v13 separates an original the host could not download or verify from
 * one that does not exist: the first can succeed on a later attempt.
 */
export const workshopTavernFailureDiagnosticSchemaV8 = workshopTavernFailureDiagnosticSchemaV7.extend({
  reason: z.enum([
    ...workshopTavernFailureDiagnosticSchemaV7.shape.reason.unwrap().options,
    'replacement-original-unreachable',
  ]).optional(),
});

export type WorkshopTavernFailureDiagnostic = z.infer<
  typeof workshopTavernFailureDiagnosticSchemaV8
>;

/**
 * Refusals of Tavern state that only the user can change, raised before any
 * write: a Tavern Helper before 4.11.0 that cannot tell this card from a
 * namesake, and character Regexes on the page that differ from the saved
 * card. Each repeats until the user corrects it in Tavern, and its evidence
 * cannot tell a host fault from the user's state, so it is guidance to show
 * rather than a fault to report.
 */
const localStateRefusalReasons = [
  'character-scripts-namesake',
  'character-regexes-unsynchronized',
] as const satisfies readonly NonNullable<WorkshopTavernFailureDiagnostic['reason']>[];

export type WorkshopTavernLocalStateRefusalReason = typeof localStateRefusalReasons[number];

/** Whether a failure is a refusal the user resolves in Tavern. */
export function isWorkshopTavernLocalStateRefusal<Diagnostic extends Pick<WorkshopTavernFailureDiagnostic, 'reason'>>(
  diagnostic: Diagnostic | undefined,
): diagnostic is Diagnostic & Readonly<{ reason: WorkshopTavernLocalStateRefusalReason }> {
  return (localStateRefusalReasons as readonly unknown[]).includes(diagnostic?.reason);
}

/** At most this many apply writes or owned host requests; the rest are counted. */
export const WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT = 16;

/** At most this many representative cache-conflict differences; more set `truncated`. */
export const WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT = 8;

/** Bounded identifier field name for cache-conflict evidence; non-identifier keys are masked as null. */
export const workshopTavernCacheConflictFieldNameSchemaV1 = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u);

const cacheConflictFieldChangeSchemaV1 = z.enum(['cached-only', 'expected-only', 'changed']);

/** One bounded difference from the expected revision, without entry bodies, field values or book names. */
const workshopTavernCacheConflictDifferenceSchemaV1 = z.union([
  z.strictObject({
    scope: z.literal('book'),
    change: z.enum(['uncomparable', 'shape-mismatch']),
  }),
  z.strictObject({
    scope: z.literal('book'),
    change: cacheConflictFieldChangeSchemaV1,
    field: workshopTavernCacheConflictFieldNameSchemaV1.nullable(),
  }),
  z.strictObject({
    scope: z.literal('entry'),
    uid: nonNegativeSafeIntegerSchema.nullable(),
    change: z.enum(['cached-only', 'expected-only', 'shape-mismatch']),
  }),
  z.strictObject({
    scope: z.literal('entry'),
    uid: nonNegativeSafeIntegerSchema.nullable(),
    change: cacheConflictFieldChangeSchemaV1,
    field: workshopTavernCacheConflictFieldNameSchemaV1.nullable(),
  }),
]);

export type WorkshopTavernCacheConflictDifferenceV1 = z.infer<
  typeof workshopTavernCacheConflictDifferenceSchemaV1
>;

/**
 * A section the host held but could not state within its schema. Its facts
 * are omitted, never guessed, and the failure itself is still delivered.
 */
const workshopTavernOmittedFailureEvidenceSchemaV1 = z.strictObject({
  status: z.literal('omitted'),
  reason: z.literal('schema-invalid'),
  issueCount: positiveSafeIntegerSchema,
});

const workshopTavernApplyWriteTargetSchemaV1 = z.enum([
  'character-regexes',
  'primary-worldbook',
  'managed-worldbook',
  'character-binding',
]);

const workshopTavernApplyReadbackSlotSchemaV1 = z.enum([
  'character-id',
  'bindings',
  'managed-worldbook',
  'workshop-regexes',
  'card-regexes',
  'primary-worldbooks',
  'blocked',
]);

/** Host v9 adds the script write and installation maintenance's book deletion. */
const workshopTavernApplyWriteTargetSchemaV2 = z.enum([
  ...workshopTavernApplyWriteTargetSchemaV1.options,
  'character-scripts',
  'worldbook-deletion',
]);

/** Host v9 adds the script slot and the maintenance re-inspection. */
const workshopTavernApplyReadbackSlotSchemaV2 = z.enum([
  ...workshopTavernApplyReadbackSlotSchemaV1.options,
  'workshop-scripts',
  'installations',
]);

function workshopTavernPersistenceEvidenceSchema<Target extends z.ZodType<string>>(
  target: Target,
) {
  return z.union([
    z.strictObject({
      status: z.literal('recorded'),
      confirmedWriteCount: nonNegativeSafeIntegerSchema,
      completion: z.enum([
        'not-submitted',
        'confirmed',
        'partial-confirmed',
        'partial-unknown',
        'unknown',
      ]),
      writes: z.array(z.strictObject({
        target,
        outcome: z.enum(['confirmed', 'not-submitted', 'conflict-not-applied', 'unknown']),
        elapsedMs: nonNegativeSafeIntegerSchema,
      })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedWriteCount: nonNegativeSafeIntegerSchema,
    }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]);
}

function workshopTavernVerificationEvidenceSchema<Slot extends z.ZodType<string>>(
  slot: Slot,
) {
  return z.union([
    z.strictObject({ status: z.literal('not-reached') }),
    z.strictObject({
      status: z.literal('unreadable'),
      /** Null when the final capture itself could not be read. */
      slot: slot.nullable(),
    }),
    z.strictObject({
      status: z.enum(['mismatch', 'uncomparable']),
      slot,
    }),
    z.strictObject({
      status: z.literal('session-invalidated'),
      invalidation: z.enum(['character-changed', 'closed', 'reloaded', 'session-closed']),
    }),
    z.strictObject({ status: z.literal('failed') }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]);
}

/**
 * Host v8 failure evidence: what the Tavern runtime knew when the action
 * failed. Every section is optional because a failure reports only the facts
 * its action reached; an absent section is not an empty one. Values are
 * opaque IDs, counts, timings and fixed vocabularies, never Tavern content.
 */
export const workshopTavernFailureEvidenceSchemaV1 = z.strictObject({
  /** Whether the captured Installation Ledger was read, absent or never obtained. */
  ledger: z.union([
    z.strictObject({
      status: z.literal('read'),
      installationId: lowercaseUuidV4Schema,
      revision: positiveSafeIntegerSchema,
      packageCount: nonNegativeSafeIntegerSchema,
      entryCount: nonNegativeSafeIntegerSchema,
    }),
    z.strictObject({ status: z.literal('no-installation') }),
    z.strictObject({ status: z.literal('not-read') }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
  /**
   * Submitted writes in order. `unknown` failed after submission, so it may
   * or may not have taken effect; `partial-confirmed` means some writes were
   * confirmed and the failed one is known not to have been applied. Over the
   * limit, writes are omitted from the middle so the terminal write stays
   * last; `confirmedWriteCount` counts every confirmed write.
   */
  persistence: workshopTavernPersistenceEvidenceSchema(
    workshopTavernApplyWriteTargetSchemaV1,
  ).optional(),
  /** Final verification after every write returned, with its readback slot. */
  verification: workshopTavernVerificationEvidenceSchema(
    workshopTavernApplyReadbackSlotSchemaV1,
  ).optional(),
  /**
   * The host read that failed, how and when, and the owned bridge requests it
   * was waiting for. `requests` is null when the bridge reported no timing.
   */
  hostRead: z.union([
    z.strictObject({
      status: z.enum(['timed-out', 'settled-with-error']),
      operation: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/u),
      elapsedMs: nonNegativeSafeIntegerSchema,
      deadlineMs: positiveSafeIntegerSchema,
      requests: z.array(z.strictObject({
        endpoint: z.enum(['settings', 'character', 'worldbook']),
        phase: z.enum(['awaiting-response', 'reading-body', 'settled', 'failed']),
        elapsedMs: nonNegativeSafeIntegerSchema,
        responseMs: nonNegativeSafeIntegerSchema.optional(),
      })).max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT).nullable(),
      omittedRequestCount: nonNegativeSafeIntegerSchema,
    }),
    workshopTavernOmittedFailureEvidenceSchemaV1,
  ]).optional(),
});

/** Host v9 evidence adds the character script write and readback slot. */
export const workshopTavernFailureEvidenceSchemaV2 = workshopTavernFailureEvidenceSchemaV1.extend({
  persistence: workshopTavernPersistenceEvidenceSchema(
    workshopTavernApplyWriteTargetSchemaV2,
  ).optional(),
  verification: workshopTavernVerificationEvidenceSchema(
    workshopTavernApplyReadbackSlotSchemaV2,
  ).optional(),
});

export type WorkshopTavernFailureEvidenceV2 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV2
>;

/**
 * Bounded Worldbook cache-conflict evidence: entry counts when both sides hold
 * an `entries` record, plus up to eight representative differences that caused
 * the refusal, never entry bodies or field values.
 */
export const workshopTavernCacheConflictEvidenceSchemaV1 = z.union([
  z.strictObject({
    status: z.literal('recorded'),
    entryCounts: z.strictObject({
      cached: nonNegativeSafeIntegerSchema,
      expected: nonNegativeSafeIntegerSchema,
    }).optional(),
    baseline: z.literal('superseded').optional(),
    differences: z.array(workshopTavernCacheConflictDifferenceSchemaV1)
      .min(1)
      .max(WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT),
    truncated: z.boolean(),
  }),
  workshopTavernOmittedFailureEvidenceSchemaV1,
]);

export type WorkshopTavernCacheConflictEvidenceV1 = z.infer<
  typeof workshopTavernCacheConflictEvidenceSchemaV1
>;

export type WorkshopTavernRecordedCacheConflictEvidenceV1 = Extract<
  WorkshopTavernCacheConflictEvidenceV1,
  { status: 'recorded' }
>;

/** Host v11 evidence adds bounded Worldbook cache-conflict differences. */
export const workshopTavernFailureEvidenceSchemaV3 = workshopTavernFailureEvidenceSchemaV2.extend({
  cacheConflict: workshopTavernCacheConflictEvidenceSchemaV1.optional(),
});

export type WorkshopTavernFailureEvidenceV3 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV3
>;

/**
 * Validates each evidence section on its own. A section outside its schema is
 * replaced by an `omitted` marker with its issue count, so one bad fact never
 * withholds the others or the failure that carries them.
 */
function boundFailureEvidenceSections(
  shape: Readonly<Record<string, z.ZodOptional<z.ZodType>>>,
  input: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const evidence: Record<string, unknown> = {};
  for (const [key, section] of Object.entries(shape)) {
    const value = input[key];
    if (value === undefined) continue;
    const parsed = section.unwrap().safeParse(value);
    evidence[key] = parsed.success
      ? parsed.data
      : { status: 'omitted', reason: 'schema-invalid', issueCount: Math.max(1, parsed.error.issues.length) };
  }
  return evidence;
}

/**
 * What the owner that refused a write before submission found different
 * from the state the write was admitted against. Each value is a fact its
 * producer established, never an inference from the public conflict class:
 *
 * - `character-changed`: the current character is not the admitted one.
 * - `working-copy-diverged`: a host working copy (live bindings, the loaded
 *   card, Tavern Helper's store, the World Info cache) differs from the
 *   admitted or persisted state.
 * - `persisted-target-changed`: the stored target differs from the admitted one.
 * - `target-exists`: a target to create already exists.
 * - `target-unlisted`: a target the write names is not listed by the host.
 * - `mutation-incompatible`: the mutation does not fit the target it was built from.
 * - `plan-changed`: the plan to apply is not the one prepared.
 * - `host-api-unavailable`: the host function the guard checks with is absent.
 * - `new-character-editor`: Tavern is editing a character that is not saved yet.
 * - `exclusive-write-unavailable`: neither a conditional settings write nor a
 *   cross-tab write claim is available.
 * - `write-claim-superseded`: another Workshop tab claimed the binding write.
 * - `write-claim-unconfirmed`: an earlier claimed binding write is not proven to have landed.
 * - `*-save-pending`: a native save of that kind is still in flight.
 * - `*-save-indeterminate`: a native save of that kind ended without a
 *   confirmed outcome; only a Tavern reload clears it.
 * - `settings-save-compressing`: a native settings request is being compressed.
 * - `settings-changed`: a native settings save started during admission.
 */
export const workshopTavernConflictOriginSchemaV1 = z.enum([
  'character-changed',
  'working-copy-diverged',
  'persisted-target-changed',
  'target-exists',
  'target-unlisted',
  'mutation-incompatible',
  'plan-changed',
  'host-api-unavailable',
  'new-character-editor',
  'exclusive-write-unavailable',
  'write-claim-superseded',
  'write-claim-unconfirmed',
  'settings-save-pending',
  'settings-save-indeterminate',
  'settings-save-compressing',
  'settings-changed',
  'worldbook-save-pending',
  'worldbook-save-indeterminate',
  'character-save-pending',
  'character-save-indeterminate',
]);

export type WorkshopTavernConflictOrigin = z.infer<typeof workshopTavernConflictOriginSchemaV1>;

/**
 * The guard that refused the write: the writer, then the step it checks at.
 * `binding-admission` runs before the write's scope opens and
 * `binding-pre-setter` immediately before either native setter;
 * `settings-admission`, `settings-pre-setter` and `settings-receipt` are the
 * native settings-save fence at admission, before the setter and while
 * draining the binding save's own requests. `mutation-admission` is the
 * controller adapter's check that a write names the target it was built
 * from, before it reaches the page owner.
 */
export const workshopTavernConflictCheckpointSchemaV1 = z.enum([
  'mutation-admission',
  'binding-admission',
  'binding-settings-read',
  'binding-claim',
  'binding-settings-refresh',
  'binding-pre-setter',
  'binding-native-setter',
  'settings-admission',
  'settings-pre-setter',
  'settings-receipt',
  'regex-admission',
  'regex-persisted-read',
  'regex-pre-write',
  'regex-mutation',
  'script-admission',
  'script-persisted-read',
  'script-pre-write',
  'script-mutation',
  'helper-save-fence',
  'character-save-fence',
  'worldbook-create',
  'worldbook-persisted-read',
  'worldbook-preflight',
  'worldbook-cache',
  'worldbook-save-fence',
  'worldbook-deletion-admission',
  'global-reset-admission',
]);

export type WorkshopTavernConflictCheckpoint = z.infer<typeof workshopTavernConflictCheckpointSchemaV1>;

/**
 * The origin and checkpoint the refusing owner named. Absent when the
 * failure is no refusal or its owner predates attributed refusals: a reader
 * then reports the origin as unavailable, never a guessed one.
 */
export const workshopTavernConflictEvidenceSchemaV1 = z.union([
  z.strictObject({
    status: z.literal('recorded'),
    origin: workshopTavernConflictOriginSchemaV1,
    checkpoint: workshopTavernConflictCheckpointSchemaV1,
  }),
  workshopTavernOmittedFailureEvidenceSchemaV1,
]);

/**
 * Why final verification did not confirm the target, beyond its slot: the
 * notice codes that block the final snapshot, and the diagnostic of the first
 * final read when that read and its one retry both failed.
 */
export const workshopTavernReadbackEvidenceSchemaV1 = z.union([
  z.strictObject({
    status: z.literal('recorded'),
    blocked: z.strictObject({
      reasons: z.array(workshopTavernSnapshotNoticeCodeSchema)
        .min(1)
        .max(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedReasonCount: nonNegativeSafeIntegerSchema,
    }).optional(),
    firstRead: workshopTavernFailureDiagnosticSchemaV7.optional(),
  }),
  workshopTavernOmittedFailureEvidenceSchemaV1,
]);

/** Host v13 evidence adds the refusing owner's origin and checkpoint and the final readback's facts. */
export const workshopTavernFailureEvidenceSchemaV4 = workshopTavernFailureEvidenceSchemaV3.extend({
  conflict: workshopTavernConflictEvidenceSchemaV1.optional(),
  readback: workshopTavernReadbackEvidenceSchemaV1.optional(),
});

export type WorkshopTavernFailureEvidenceV4 = z.infer<
  typeof workshopTavernFailureEvidenceSchemaV4
>;

/** The current failure evidence. */
export type WorkshopTavernFailureEvidence = WorkshopTavernFailureEvidenceV4;

/** Bounds each section of host v13 evidence on its own. */
export function boundWorkshopTavernFailureEvidenceV4(
  input: Readonly<Partial<Record<keyof WorkshopTavernFailureEvidenceV4, unknown>>>,
): WorkshopTavernFailureEvidenceV4 {
  return workshopTavernFailureEvidenceSchemaV4.parse(
    boundFailureEvidenceSections(workshopTavernFailureEvidenceSchemaV4.shape, input),
  );
}

/** What the host knows of a mutation's writes together. */
export type WorkshopTavernWriteCompletion = Extract<
  NonNullable<WorkshopTavernFailureEvidence['persistence']>,
  { status: 'recorded' }
>['completion'];

/**
 * Whether a guard refuses after its write was submitted: `settings-receipt`
 * drains the settings requests of a binding save the host already read back.
 * The host records that write as not applied, but it may have taken effect.
 */
export function isWorkshopTavernRefusalAfterSubmission(
  conflict: WorkshopTavernFailureEvidence['conflict'],
): boolean {
  return conflict?.status === 'recorded' && conflict.checkpoint === 'settings-receipt';
}

const writeOutcomes = {
  'not-submitted': 'not_submitted',
  confirmed: 'committed',
  'partial-confirmed': 'partial',
  'partial-unknown': 'unknown',
  unknown: 'unknown',
} as const satisfies Readonly<Record<WorkshopTavernWriteCompletion, string>>;

/**
 * The state effect of a failed Tavern mutation in the vocabulary every failure
 * record shares. The Tavern runtime's event and the Workshop page's read it
 * from the same evidence, so one action has one outcome. Confirmed writes whose
 * final readback differs from the target are a known change that is not the
 * requested one: `partial`, never `committed`.
 */
export function workshopTavernWriteOutcome(
  completion: WorkshopTavernWriteCompletion,
  facts: Readonly<{
    conflict?: WorkshopTavernFailureEvidence['conflict'];
    /** The final readback decoded and is not the target. */
    targetMissed?: boolean;
  }> = {},
): typeof writeOutcomes[WorkshopTavernWriteCompletion] {
  if (completion === 'confirmed') return facts.targetMissed === true ? 'partial' : 'committed';
  return isWorkshopTavernRefusalAfterSubmission(facts.conflict) ? 'unknown' : writeOutcomes[completion];
}
