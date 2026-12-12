import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { AuthoringDraftData, authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';

type Transaction = WorkshopDatabaseTransaction;

/** A Draft's current revision and content, and whether a Submission froze it. */
type ValidationDraftState = Readonly<{
  draftId: string;
  workItemId: string;
  revision: number;
  contentHash: string;
  frozen: boolean;
}>;

/** Reads a Draft's current state. Authoring owns the Draft rows and supplies the reader. */
export type ValidationDraftStateReader = Readonly<{
  readDraftState(transaction: Transaction, draftId: string): Promise<ValidationDraftState | null>;
}>;

type ValidationLocatedDraft = Readonly<{
  draftId: string;
  workItemId: string;
  packageRecordId: string;
}>;

type ValidationLockedDraftPackage = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
}>;

type ValidationLockedDraftWorkItem = Readonly<{
  workflow: Readonly<{
    workItemId: string;
    status: string;
    baseReleaseId: string | null;
  }>;
  draft: Readonly<{
    draftId: string;
    revision: number;
    contentHash: string;
    payloadBytes: number;
    frozen: boolean;
  }>;
}>;

type ValidationDraftPrivateImageReference = Readonly<{
  assetId: string;
  packageRecordId: string;
  privateObjectId: string;
}>;

/**
 * Authoring's Draft rows as run preparation, retention and submission admit
 * them. Every call runs in the caller's transaction. Locks keep the package
 * -> workflow -> Draft order: locateDraft, lockDraftPackage, any locks the
 * caller keeps between package and workflow, then lockDraftWorkItem.
 */
export type ValidationDraftPort = ValidationDraftStateReader & Readonly<{
  locateDraft(transaction: Transaction, draftId: string): Promise<ValidationLocatedDraft | null>;
  /** Locks the Draft's package; null when it was deleted. */
  lockDraftPackage(
    transaction: Transaction,
    located: ValidationLocatedDraft,
  ): Promise<ValidationLockedDraftPackage | null>;
  /** Locks the Draft's workflow and then the Draft. */
  lockDraftWorkItem(
    transaction: Transaction,
    located: ValidationLocatedDraft,
    lockedPackage: ValidationLockedDraftPackage,
  ): Promise<ValidationLockedDraftWorkItem | null>;
  /** The current Draft content; throws when it cannot be materialized. */
  readMaterializedDraft(transaction: Transaction, draftId: string): Promise<Readonly<{
    envelope: ReturnType<typeof authoringDraftCodec.encode>;
    data: AuthoringDraftData;
  }>>;
  /** Which of the Drafts are unfrozen with their workflow still in draft. */
  readEditableDraftIds(transaction: Transaction, draftIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** Locks the still-editable Drafts among these, skipping those another transaction holds. */
  tryLockEditableDrafts(transaction: Transaction, draftIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** The Draft's private image references, ordered by asset. */
  readPrivateImageReferences(
    transaction: Transaction,
    draftId: string,
  ): Promise<readonly ValidationDraftPrivateImageReference[]>;
  deletePrivateImageReferences(transaction: Transaction, draftId: string): Promise<void>;
  /** Freezes the Draft at exactly this revision and content; false when it changed or is frozen. */
  freezeDraft(
    transaction: Transaction,
    draft: Readonly<{ draftId: string; revision: number; contentHash: string }>,
  ): Promise<boolean>;
}>;
