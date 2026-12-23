import { CryptoOperationError } from '@daoyuan/crypto/errors';

export type WorkshopDymodVerificationStage =
  | 'registry-snapshot'
  | 'artifacts';

/** The one check that refused the transferred bytes. Several checks share a reason; `ruleId` and `stage` tell them apart. */
export type WorkshopDymodRejectionReason =
  // The input or a transferred document could not be read.
  | 'input-invalid'
  | 'key-registry-invalid'
  | 'encoding-invalid'
  | 'json-invalid'
  | 'schema-mismatch'
  | 'not-canonical'
  | 'archive-invalid'
  | 'over-limit'
  // Signatures and byte identities.
  | 'trust-domain-mismatch'
  | 'signing-key-unknown'
  | 'signature-malformed'
  | 'signature-mismatch'
  | 'byte-length-mismatch'
  | 'digest-mismatch'
  // The signed Registry snapshot and what the plan takes from it.
  | 'snapshot-outside-validity'
  | 'snapshot-identity-mismatch'
  | 'package-identity-reserved'
  | 'package-duplicated'
  | 'release-duplicated'
  | 'release-not-in-index'
  | 'release-identity-mismatch'
  | 'relations-unsatisfied'
  | 'builtin-dlc-not-offered'
  | 'replacement-order-mismatch'
  | 'historical-document-unused'
  // The transferred set against the plan and the Index.
  | 'transfer-count-mismatch'
  | 'transfer-duplicated'
  // The archive against its signed manifest and ReleaseDocument.
  | 'file-inventory-mismatch'
  | 'text-content-mismatch'
  | 'package-identity-mismatch'
  | 'image-layout-mismatch'
  | 'relations-mismatch'
  | 'ordering-mismatch'
  | 'opening-presets-mismatch'
  | 'entry-inventory-mismatch'
  | 'entry-content-mismatch'
  | 'entry-local-id-duplicated'
  | 'asset-identity-mismatch'
  | 'resource-references-invalid'
  // The plan against the signed release.
  | 'content-version-mismatch'
  | 'plan-entries-mismatch'
  | 'plan-replacements-mismatch';

/** Bytes a check refused. The facts name the check only, never a value it read. */
export class WorkshopDymodVerificationError extends Error {
  readonly _tag = 'WorkshopDymodVerificationError' as const;
  readonly code = 'WORKSHOP_DYMOD_VERIFICATION_FAILED' as const;
  readonly stage: WorkshopDymodVerificationStage;
  /** The installation rule whose finding refused the bytes; absent for a check outside a ruleset. */
  readonly ruleId?: string;

  constructor(
    readonly reason: WorkshopDymodRejectionReason,
    options: ErrorOptions & Readonly<{ stage?: WorkshopDymodVerificationStage; ruleId?: string }> = {},
  ) {
    super(`Workshop .dymod verification failed: ${reason}`, options);
    this.name = 'WorkshopDymodVerificationError';
    this.stage = options.stage ?? 'artifacts';
    this.ruleId = options.ruleId;
  }
}

/** Local failure context; never serialized into a Tavern message. */
export class WorkshopDymodCryptoError extends CryptoOperationError {
  constructor(
    readonly stage: WorkshopDymodVerificationStage,
    cause: CryptoOperationError,
  ) {
    super(cause.reason, cause.algorithm, cause.operation, { cause });
    this.name = 'WorkshopDymodCryptoError';
  }
}
