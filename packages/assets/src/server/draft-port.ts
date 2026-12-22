import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

type Transaction = WorkshopDatabaseTransaction;

/** The package a Draft belongs to, which Assets authorizes and charges. */
export type AssetDraftPackage = Readonly<{
  packageRecordId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
}>;

/** Where a Draft lives, found without locks. */
type AssetLocatedDraft = Readonly<{
  draftId: string;
  workItemId: string;
  packageRecordId: string;
}>;

/**
 * Authoring's Draft rows as upload, normalization, attachment and
 * entry-content admission use them. Authoring owns the rows and supplies the
 * port; every call runs in the caller's transaction. Locks keep the package
 * -> workflow -> Draft order: lockDraftPackage, any locks the caller keeps
 * between package and workflow, then lockEditableDraftWorkItem for a located
 * Draft or lockEditableDraftOfPackage for an upload claim's recorded Draft
 * and package.
 */
export type WorkshopAssetDraftPort = Readonly<{
  /** The Draft's package unless it was deleted, read without locks. */
  readDraftPackage(transaction: Transaction, draftId: string): Promise<AssetDraftPackage | null>;
  locateDraft(transaction: Transaction, draftId: string): Promise<AssetLocatedDraft | null>;
  /** Locks the package; null when it was deleted. */
  lockDraftPackage(
    transaction: Transaction,
    draft: Readonly<{ packageRecordId: string }>,
  ): Promise<AssetDraftPackage | null>;
  /** Locks the located Draft's workflow while it is in draft, then the Draft while it is unfrozen. */
  lockEditableDraftWorkItem(
    transaction: Transaction,
    located: AssetLocatedDraft,
    lockedPackage: Readonly<{ packageRecordId: string }>,
  ): Promise<boolean>;
  /** Locks the editable Draft's workflow and then the Draft; false unless it is editable in this package. */
  lockEditableDraftOfPackage(
    transaction: Transaction,
    draft: Readonly<{ draftId: string; packageRecordId: string }>,
  ): Promise<boolean>;
}>;
