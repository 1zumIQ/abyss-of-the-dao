import 'server-only';

import type {
  ListWorkshopAdminHistoryQueryV1,
  ListWorkshopPublisherReleasesQueryV1,
  ListWorkshopPublishersQueryV1,
  WorkshopPublisherAdminMutationResultV1,
  WorkshopPublisherAdministrationAuditDataV1,
  WorkshopPublisherDetailReadModelV1,
  WorkshopPublisherListReadModelV1,
  WorkshopPublisherPunishmentHistoryReadModelV1,
  WorkshopPublisherReleaseHistoryReadModelV1,
  WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

export type WorkshopPublisherStatusMutationRecord = Readonly<{
  actorProfileId: string;
  mutationId: string;
  publisherId: string;
  expectedStatus: 'active' | 'banned';
  expectedSecurityRevision: number;
  status: 'active' | 'banned';
  reason: string;
  createOccurredAt: () => Date;
}>;

export type WorkshopPublisherRoleMutationRecord = Readonly<{
  actorProfileId: string;
  mutationId: string;
  publisherId: string;
  role: 'moderator' | 'admin';
  action: 'grant' | 'revoke';
  expectedAssigned: boolean;
  expectedSecurityRevision: number;
  reason: string;
  createRoleGrantId: () => string;
  createOccurredAt: () => Date;
}>;

export interface WorkshopPublisherAdministrationPersistence<Transaction> {
  listPublishers(
    transaction: Transaction,
    actorProfileId: string,
    query: ListWorkshopPublishersQueryV1,
  ): Promise<WorkshopPublisherListReadModelV1>;
  getPublisher(
    transaction: Transaction,
    actorProfileId: string,
    publisherId: string,
  ): Promise<WorkshopPublisherDetailReadModelV1 | null>;
  listReleases(
    transaction: Transaction,
    actorProfileId: string,
    publisherId: string,
    query: ListWorkshopPublisherReleasesQueryV1,
  ): Promise<WorkshopPublisherReleaseHistoryReadModelV1 | null>;
  listPunishments(
    transaction: Transaction,
    actorProfileId: string,
    publisherId: string,
    query: ListWorkshopAdminHistoryQueryV1,
  ): Promise<WorkshopPublisherPunishmentHistoryReadModelV1 | null>;
  listRoleHistory(
    transaction: Transaction,
    actorProfileId: string,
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
