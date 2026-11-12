import 'server-only';

import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
  WorkshopPrivateObjectCleanupReadModelV2,
  WorkshopPrivateObjectCleanupReprocessDataV2,
  WorkshopPublicationCleanupReadModelV2,
  WorkshopPublicationCleanupReprocessDataV2,
  WorkshopScriptReviewReportCleanupReadModelV2,
  WorkshopScriptReviewReportCleanupReprocessDataV2,
  WorkshopUploadCleanupReadModelV1,
  WorkshopUploadCleanupReprocessDataV1,
} from '@daoyuan/workshop-governance/administration/domain';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

export type WorkshopCleanupAdministrationEnvironment = 'preview' | 'production';

type WorkshopCleanupReprocessRegistration<Data> = Readonly<{
  data: Data;
  createdOutboxId: string | null;
}>;

export type WorkshopCleanupReprocessRecord = Readonly<{
  actor: WorkshopActor;
  clientRequestId: string;
  outboxId: string;
  environment: WorkshopCleanupAdministrationEnvironment;
  now: Date;
}>;

export type WorkshopCleanupAdministrationPersistence<Transaction> = Readonly<{
  listUploadCleanup: (
    transaction: Transaction,
    environment: WorkshopCleanupAdministrationEnvironment,
    now: Date,
    query: ListWorkshopUploadCleanupQueryV1,
  ) => Promise<WorkshopUploadCleanupReadModelV1>;
  listPrivateObjectCleanup: (
    transaction: Transaction,
    environment: WorkshopCleanupAdministrationEnvironment,
    now: Date,
    query: ListWorkshopPrivateObjectCleanupQueryV1,
  ) => Promise<WorkshopPrivateObjectCleanupReadModelV2>;
  listPublicationCleanup: (
    transaction: Transaction,
    environment: WorkshopCleanupAdministrationEnvironment,
    now: Date,
    query: ListWorkshopPublicationCleanupQueryV1,
  ) => Promise<WorkshopPublicationCleanupReadModelV2>;
  listScriptReviewReportCleanup: (
    transaction: Transaction,
    environment: WorkshopCleanupAdministrationEnvironment,
    now: Date,
    query: ListWorkshopScriptReviewReportCleanupQueryV1,
  ) => Promise<WorkshopScriptReviewReportCleanupReadModelV2>;
  reprocessUploadCleanup: (
    transaction: Transaction,
    uploadIntentId: string,
    record: WorkshopCleanupReprocessRecord,
  ) => Promise<WorkshopCleanupReprocessRegistration<
    WorkshopUploadCleanupReprocessDataV1
  >>;
  reprocessPrivateObjectCleanup: (
    transaction: Transaction,
    privateObjectId: string,
    record: WorkshopCleanupReprocessRecord,
  ) => Promise<WorkshopCleanupReprocessRegistration<
    WorkshopPrivateObjectCleanupReprocessDataV2
  >>;
  reprocessPublicationCleanup: (
    transaction: Transaction,
    cleanupBatchId: string,
    record: WorkshopCleanupReprocessRecord,
  ) => Promise<WorkshopCleanupReprocessRegistration<
    WorkshopPublicationCleanupReprocessDataV2
  >>;
  reprocessScriptReviewReportCleanup: (
    transaction: Transaction,
    packageRecordId: string,
    record: WorkshopCleanupReprocessRecord,
  ) => Promise<WorkshopCleanupReprocessRegistration<
    WorkshopScriptReviewReportCleanupReprocessDataV2
  >>;
}>;
