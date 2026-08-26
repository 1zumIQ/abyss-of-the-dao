import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
  RestoreWorkshopPackageReleaseCommandDataV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
  WorkshopPackageReleaseModerationMutationV1,
  YankWorkshopPackageReleaseCommandDataV1,
} from '@/modules/moderation/domain';

export type WorkshopPackageReleaseReadPersistence<Transaction> = Readonly<{
  readPackageReleases: (
    transaction: Transaction,
    packageRecordId: string,
    query: ListWorkshopPackageReleaseGovernanceQueryV1,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

type WorkshopPackageReleaseModerationRecord<Command> = Readonly<{
  actor: WorkshopActor;
  command: Command;
  createOccurredAt: () => string;
}>;

export type WorkshopYankPackageReleaseRecord =
  WorkshopPackageReleaseModerationRecord<YankWorkshopPackageReleaseCommandDataV1>;

export type WorkshopRestorePackageReleaseRecord =
  WorkshopPackageReleaseModerationRecord<RestoreWorkshopPackageReleaseCommandDataV1>;

export type WorkshopPackageReleaseModerationPersistenceFailureCode =
  | 'RELEASE_NOT_FOUND'
  | 'RELEASE_STATE_CONFLICT'
  | 'MUTATION_ID_CONFLICT'
  | 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED';

export type WorkshopPackageReleaseModerationPersistenceResult =
  | Readonly<{
      ok: true;
      value: WorkshopPackageReleaseModerationMutationV1;
      registryRequestId: string | null;
    }>
  | Readonly<{
      ok: false;
      code: WorkshopPackageReleaseModerationPersistenceFailureCode;
    }>;

export type WorkshopPackageReleaseModerationPersistence<Transaction> = Readonly<{
  yankRelease: (
    transaction: Transaction,
    record: WorkshopYankPackageReleaseRecord,
  ) => Promise<WorkshopPackageReleaseModerationPersistenceResult>;
  restoreRelease: (
    transaction: Transaction,
    record: WorkshopRestorePackageReleaseRecord,
  ) => Promise<WorkshopPackageReleaseModerationPersistenceResult>;
}>;
