import 'server-only';

import type {
  ListWorkshopAdminHistoryQueryV1,
  ListWorkshopPublisherWorksQueryV1,
  ListWorkshopPublishersQueryV1,
  SetWorkshopPublisherStatusCommandDataV1,
  WorkshopPublisherAdminMutationResultV1,
  WorkshopPublisherAdministrationAuditDataV1,
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherListReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherWorksReadModelV1,
  WorkshopPublisherRoleCommandDataV1,
  WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

export type WorkshopPublisherStatusMutationRecord = Readonly<SetWorkshopPublisherStatusCommandDataV1 & {
  actorProfileId: string;
  createOccurredAt: () => Date;
}>;

export type WorkshopPublisherRoleMutationRecord = Readonly<WorkshopPublisherRoleCommandDataV1 & {
  actorProfileId: string;
  createRoleGrantId: () => string;
  createOccurredAt: () => Date;
}>;

/**
 * The service checks a reader's capability on the actor of the same snapshot. The mutations re-read
 * and check the actor under their own locks.
 */
export interface WorkshopPublisherAdministrationPersistence<Transaction> {
  listPublishers(
    transaction: Transaction,
    query: ListWorkshopPublishersQueryV1,
  ): Promise<WorkshopPublisherListReadModelV1>;
  getPublisher(
    transaction: Transaction,
    actorProfileId: string,
    publisherId: string,
  ): Promise<WorkshopPublisherDetailReadModelV1 | null>;
  listWorks(
    transaction: Transaction,
    publisherId: string,
    query: ListWorkshopPublisherWorksQueryV1,
  ): Promise<WorkshopPublisherWorksReadModelV1 | null>;
  listPunishments(
    transaction: Transaction,
    publisherId: string,
    query: ListWorkshopAdminHistoryQueryV1,
  ): Promise<WorkshopPublisherPunishmentHistoryReadModelV1 | null>;
  listRoleHistory(
    transaction: Transaction,
    publisherId: string,
    query: ListWorkshopAdminHistoryQueryV1,
  ): Promise<WorkshopPublisherRoleHistoryReadModelV1 | null>;
  setStatus(
    transaction: Transaction,
    record: WorkshopPublisherStatusMutationRecord,
  ): Promise<WorkshopPublisherAdminMutationResultV1>;
  mutateRole(
    transaction: Transaction,
    record: WorkshopPublisherRoleMutationRecord,
  ): Promise<WorkshopPublisherAdminMutationResultV1>;
}

export type WorkshopPublisherAdministrationAuditReplay = Readonly<{
  actorProfileId: string | null;
  subjectProfileId: string | null;
  occurredAt: Date;
  data: WorkshopPublisherAdministrationAuditDataV1;
}>;
