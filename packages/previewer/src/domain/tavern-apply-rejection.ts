import { workshopTavernArtifactIdentitySchemaV1 } from '@daoyuan/domain/tavern';
import { z } from 'zod';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';

/**
 * Every check that can reject a Tavern apply plan in the Worker. Each known
 * rejection keeps its own reason so the verdict, Worker replies and copied
 * error codes never collapse different failures into one.
 */
export const workshopTavernApplyPlanFailureReasonsV1 = [
  'card-recognition-invalid',
  'proposal-plan-invalid',
  'package-plan-invalid',
  'builtin-regex-change-invalid',
  'primary-switch-change-invalid',
  'plan-contract-invalid',
  'package-target-unresolved',
  'target-release-evidence-incomplete',
  'installed-package-ambiguous',
  'physical-release-ambiguous',
  'physical-inventory-ambiguous',
  'physical-inventory-not-recoverable',
  'package-body-state-unavailable',
  'package-body-intent-mismatch',
  'target-entry-incomplete',
  'target-inventory-mismatch',
  'installed-inventory-mismatch',
  'preserved-entry-not-physical',
  'preserved-regex-id-mismatch',
  'removal-target-not-ledger-bound',
  'retained-package-source-mismatch',
  'retained-package-evidence-unavailable',
  'release-evidence-unavailable',
  'release-document-unavailable',
  'release-identity-conflict',
  'regex-ownership-ambiguous',
  'regex-locator-unavailable',
  'regex-identity-contradictory',
  'source-evidence-unavailable',
  'withdrawn-source-inventory-mismatch',
  'withdrawn-source-not-ledger-covered',
  'source-marker-inventory-invalid',
  'unmanaged-source-unverifiable',
  'unmanaged-source-evidence-missing',
  'unmanaged-source-entry-unsigned',
  'unmanaged-source-entry-not-signed',
  'source-entry-inventory-incomplete',
  'source-entry-ambiguous',
  'source-entry-switch-unavailable',
  'unrecorded-regex-evidence-missing',
  'unrecorded-regex-not-signed',
  'target-scripts-unsupported',
  'target-scripts-unreadable',
  // An in-place replacement cannot be merged, restored or verified.
  'replacement-plan-invalid',
] as const;

export type WorkshopTavernApplyPlanFailureReasonV1 =
  typeof workshopTavernApplyPlanFailureReasonsV1[number];

/** At most this many observations of one kind; the rest are counted. */
export const WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT = 8;
/** At most this many entry IDs per inventory difference; the rest are counted. */
export const WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT = 16;
const WORKSHOP_TAVERN_APPLY_EVIDENCE_ID_LENGTH = 128;

const WORKSHOP_TAVERN_APPLY_EVIDENCE_TRUNCATION = '...';

const evidenceIdSchema = z.string().min(1)
  .max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ID_LENGTH);
const evidenceCountSchema = z.number().int().nonnegative().safe();
const evidenceReleaseSchema = z.strictObject({
  packageId: evidenceIdSchema,
  version: evidenceIdSchema,
  /** Null when the captured marker named no verified artifact. */
  artifactSha256: workshopTavernArtifactIdentitySchemaV1.shape.sha256.nullable(),
});
const evidenceEntrySchema = z.strictObject({
  packageId: evidenceIdSchema,
  entryId: evidenceIdSchema,
});

/**
 * One captured Regex the check looked at. `regexId` is null when the captured
 * locator was unreadable; `claims` are the Workshop markers recognized on it.
 */
const regexObservationSchema = z.strictObject({
  scope: z.enum(['character', 'global', 'preset']),
  /** 1-based position among the scope's stored Regex on the host. */
  position: z.number().int().positive().safe(),
  regexId: evidenceIdSchema.nullable(),
  claims: z.array(evidenceEntrySchema).max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT),
  omittedClaimCount: evidenceCountSchema,
});

const capturedStateSchema = z.strictObject({
  snapshotId: evidenceIdSchema,
  /** Null when the capture carried no Installation Ledger. */
  installation: z.strictObject({
    installationId: evidenceIdSchema,
    revision: evidenceCountSchema,
  }).nullable(),
});

const regexIdentityEvidenceSchemaV1 = z.strictObject({
  kind: z.literal('regex-identity'),
  /** The comparison that rejected. */
  basis: z.enum([
    'ledger-recorded-regex-id',
    'one-regex-source-per-entry',
    'one-regex-id-per-entry',
    'readable-regex-locator',
  ]),
  scope: z.literal('character'),
  release: evidenceReleaseSchema,
  entryId: evidenceIdSchema,
  capture: capturedStateSchema,
  ledger: z.strictObject({
    status: z.enum([
      'recorded',
      'entry-not-recorded',
      'package-not-recorded',
      'no-installation',
    ]),
    /** The Ledger package's version, when it records this package. */
    version: evidenceIdSchema.nullable(),
    regexId: evidenceIdSchema.nullable(),
  }),
  /** The signed release's preferred ID; null when its document is unavailable. */
  signedRegexId: evidenceIdSchema.nullable(),
  /**
   * How the Ledger ID relates to the signed one. A host may assign another ID
   * at installation, so `reassigned-at-installation` alone is not corruption.
   */
  ledgerAssignment: z.enum(['signed-id', 'reassigned-at-installation', 'unknown']),
  /** The captured Regex(es) the entry's markers claim. */
  candidates: z.array(regexObservationSchema).max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT),
  omittedCandidateCount: evidenceCountSchema,
  /**
   * The single candidate compared field by field with the signed Regex under
   * its own ID and switch; only field names leave the Worker. Null: not compared.
   */
  signedContent: z.strictObject({
    status: z.enum(['matches', 'differs', 'unavailable']),
    differingFields: z.array(z.string().min(1).max(64))
      .max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT),
  }).nullable(),
  /** The shared stand-in rule's rejection, when that rule decided the check. */
  standInRejection: z.enum([
    'signed-evidence-unavailable',
    'signed-release-mismatch',
    'signed-regex-unavailable',
    'marker-regex-absent',
    'marker-regex-ambiguous',
    'marker-regex-owned',
    'marker-regex-not-signed',
  ]).nullable(),
  /** Captured Regexes in any scope whose ID equals the Ledger's recorded ID. */
  recordedIdObservations: z.array(regexObservationSchema)
    .max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT),
  omittedRecordedIdObservationCount: evidenceCountSchema,
});

const entryIdListSchema = z.array(evidenceIdSchema)
  .max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT);

/**
 * The kinds an inventory names: plans, Ledgers and physical sources hold only
 * installable entries. Evidence stays inside one build (current-only Worker
 * replies), so it follows the current entry-content version.
 */
export const workshopTavernApplyEvidenceEntryKindsV1 =
  installableWorkshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
const entryKindSchema = z.enum(workshopTavernApplyEvidenceEntryKindsV1);

const entryInventoryEvidenceSchemaV1 = z.strictObject({
  kind: z.literal('entry-inventory'),
  /** Which observed inventory was compared with which expected one. */
  comparison: z.enum([
    'physical-unique',
    'physical-against-signed',
    'body-intent-against-physical',
    'preserve-intent-against-physical',
    'source-against-recognized',
    'target-against-proposal',
    'ledger-against-signed',
    'ledger-against-recognized',
  ]),
  release: evidenceReleaseSchema,
  capture: capturedStateSchema,
  expectedCount: evidenceCountSchema,
  observedCount: evidenceCountSchema,
  /** Expected entries absent from the observed inventory. */
  missingEntryIds: entryIdListSchema,
  omittedMissingCount: evidenceCountSchema,
  /** Observed entries the expected inventory does not contain. */
  unexpectedEntryIds: entryIdListSchema,
  omittedUnexpectedCount: evidenceCountSchema,
  duplicateEntryIds: entryIdListSchema,
  omittedDuplicateCount: evidenceCountSchema,
  /** Entries present in both inventories under a different kind. */
  kindMismatches: z.array(z.strictObject({
    entryId: evidenceIdSchema,
    expectedKind: entryKindSchema,
    observedKind: entryKindSchema,
  })).max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT),
  omittedKindMismatchCount: evidenceCountSchema,
  /** Same members in another order; only meaningful for ordered comparisons. */
  orderDiffers: z.boolean(),
}).superRefine((value, context) => {
  // Equal counts alone must not be read as equal inventories.
  if (
    value.missingEntryIds.length + value.omittedMissingCount
    + value.unexpectedEntryIds.length + value.omittedUnexpectedCount
    + value.duplicateEntryIds.length + value.omittedDuplicateCount
    + value.kindMismatches.length + value.omittedKindMismatchCount === 0
    && !value.orderDiffers
    && value.expectedCount === value.observedCount
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Inventory evidence must state the difference it explains',
    });
  }
});

export const workshopTavernApplyUnavailableInputsV1 = [
  'registry-snapshot',
  'tavern-snapshot',
  'installation-recognition',
  'release-evidence-closure',
  'registry-release',
  'registry-artifact-match',
  'hydrated-release-document',
  'package-body-state',
] as const;

const unavailableInputEvidenceSchemaV1 = z.strictObject({
  kind: z.literal('input-unavailable'),
  /** The inputs the check needed but did not have; never a known empty value. */
  missing: z.array(z.enum(workshopTavernApplyUnavailableInputsV1)).min(1).max(8),
  capture: capturedStateSchema.nullable(),
});

/**
 * Bounded, locale-free facts behind one rejected check: the compared
 * operands and the captured state they came from. Values are public package
 * and entry identifiers or opaque host IDs, never content bodies.
 */
export const workshopTavernApplyPlanFailureEvidenceSchemaV1 = z.discriminatedUnion('kind', [
  regexIdentityEvidenceSchemaV1,
  entryInventoryEvidenceSchemaV1,
  unavailableInputEvidenceSchemaV1,
]);

export type WorkshopTavernApplyPlanFailureEvidenceV1 = z.infer<
  typeof workshopTavernApplyPlanFailureEvidenceSchemaV1
>;
export type WorkshopTavernApplyRegexObservationV1 = z.infer<typeof regexObservationSchema>;

/** The package entry a rejection concerns. */
export const workshopTavernApplyPlanFailureSubjectSchemaV1 = z.strictObject({
  packageId: evidenceIdSchema,
  entryId: evidenceIdSchema.nullable(),
});

export type WorkshopTavernApplyPlanFailureSubjectV1 = z.infer<
  typeof workshopTavernApplyPlanFailureSubjectSchemaV1
>;

/**
 * Truncates an ID to the evidence bound with an ASCII marker, so a cut
 * package or entry ID remains a valid copied-diagnostics label.
 */
export function boundedWorkshopTavernEvidenceId(value: string): string {
  return value.length > WORKSHOP_TAVERN_APPLY_EVIDENCE_ID_LENGTH
    ? `${value.slice(0, WORKSHOP_TAVERN_APPLY_EVIDENCE_ID_LENGTH - WORKSHOP_TAVERN_APPLY_EVIDENCE_TRUNCATION.length)}${WORKSHOP_TAVERN_APPLY_EVIDENCE_TRUNCATION}`
    : value;
}

/**
 * Evidence the owner held but that failed its schema: never sent partially,
 * but named with its kind and the failing schema paths (never values).
 */
export const workshopTavernApplyEvidenceOmissionSchemaV1 = z.strictObject({
  reason: z.literal('schema-invalid'),
  kind: z.enum(['regex-identity', 'entry-inventory', 'input-unavailable']).nullable(),
  issueCount: z.number().int().positive().safe(),
  paths: z.array(z.string().min(1).max(128).regex(/^[A-Za-z0-9_.]+$/u))
    .max(WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT),
});

export type WorkshopTavernApplyEvidenceOmissionV1 = z.infer<
  typeof workshopTavernApplyEvidenceOmissionSchemaV1
>;

/** Describes evidence that failed its schema without copying any of its values. */
export function workshopTavernApplyEvidenceOmissionV1(
  evidence: unknown,
  error: z.ZodError,
): WorkshopTavernApplyEvidenceOmissionV1 {
  const kind = typeof evidence === 'object' && evidence !== null
    ? (evidence as { kind?: unknown }).kind
    : undefined;
  const kinds = workshopTavernApplyEvidenceOmissionSchemaV1.shape.kind.unwrap();
  const paths = [...new Set(error.issues.map(({ path }) => (
    path.map((segment) => (typeof segment === 'symbol' ? '?' : String(segment)))
      .join('.')
      .replace(/[^A-Za-z0-9_.]/gu, '_')
      .slice(0, 128) || 'evidence'
  )))];
  return {
    reason: 'schema-invalid',
    kind: kinds.safeParse(kind).success ? kinds.parse(kind) : null,
    issueCount: Math.max(1, error.issues.length),
    paths: paths.slice(0, WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT),
  };
}

/** One rejected plan check and the package entry it concerns, when known. */
export type LocalPreviewTavernApplyRejectionV1 = Readonly<{
  reason: WorkshopTavernApplyPlanFailureReasonV1;
  packageId: string | null;
  entryId: string | null;
  /** Absent when the check recorded no comparison operands. */
  evidence?: WorkshopTavernApplyPlanFailureEvidenceV1;
}>;

/** The stable error code shown in the verdict and in copied diagnostics. */
export function workshopTavernApplyPlanErrorCodeV1(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
): string {
  return `WORKSHOP_TAVERN_APPLY_PLAN_${reason.toUpperCase().replaceAll('-', '_')}`;
}

/**
 * Rejections caused by release evidence or body state the Worker had not yet
 * loaded. A new check can load it; every other rejection describes the
 * captured Tavern state, so only reading the character again can change it.
 */
const workshopTavernApplyRecheckReasonsV1: ReadonlySet<WorkshopTavernApplyPlanFailureReasonV1> = new Set([
  'target-release-evidence-incomplete',
  'package-body-state-unavailable',
  'retained-package-evidence-unavailable',
  'release-evidence-unavailable',
  'release-document-unavailable',
  'source-evidence-unavailable',
  'unmanaged-source-evidence-missing',
  'unrecorded-regex-evidence-missing',
]);

/** The supported next action after a plan rejection; nothing was written to Tavern. */
export function workshopTavernApplyPlanRecoveryV1(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
): 'recheck' | 'reread' {
  return workshopTavernApplyRecheckReasonsV1.has(reason) ? 'recheck' : 'reread';
}
