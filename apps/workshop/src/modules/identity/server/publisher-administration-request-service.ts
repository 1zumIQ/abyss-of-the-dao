import 'server-only';

import {
  WorkshopIdentityError,
  type GrantWorkshopPublisherRoleCommandV1,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherReleasesQueryV1,
  type ListWorkshopPublishersQueryV1,
  type RevokeWorkshopPublisherRoleCommandV1,
  type SetWorkshopPublisherStatusCommandV1,
  type WorkshopActor,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';

import type { WorkshopRequestIdentity } from './request-actor';
import type {
  WorkshopPublisherAdministrationService,
} from './publisher-administration-service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPublisherAdministrationRequestService = Readonly<{
  listPublishers: (
    request: Request,
    query: ListWorkshopPublishersQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherListReadModelV1>;
  getPublisher: (
    request: Request,
    publisherId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherDetailReadModelV1>;
  listPunishments: (
    request: Request,
    publisherId: string,
    query: ListWorkshopAdminHistoryQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherPunishmentHistoryReadModelV1>;
  listReleases: (
    request: Request,
    publisherId: string,
    query: ListWorkshopPublisherReleasesQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherReleaseHistoryReadModelV1>;
  listRoleHistory: (
    request: Request,
    publisherId: string,
    query: ListWorkshopAdminHistoryQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherRoleHistoryReadModelV1>;
  setStatus: (
    request: Request,
    command: SetWorkshopPublisherStatusCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherAdminMutationResultV1>;
  grantRole: (
    request: Request,
    command: GrantWorkshopPublisherRoleCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherAdminMutationResultV1>;
  revokeRole: (
    request: Request,
    command: RevokeWorkshopPublisherRoleCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublisherAdminMutationResultV1>;
}>;

export type WorkshopPublisherAdministrationTransactionRunner<Transaction> =
  <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;

function administrationPermissionRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'Workshop administration permission is required',
  );
}

export function createWorkshopPublisherAdministrationRequestService<Transaction>(
  identity: Pick<WorkshopRequestIdentity<Transaction>, 'readActor'>,
  administration: WorkshopPublisherAdministrationService<Transaction>,
  runInTransaction: WorkshopPublisherAdministrationTransactionRunner<Transaction>,
): WorkshopPublisherAdministrationRequestService {
  async function withActor<Result>(
    request: Request,
    operation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
    environment: WorkshopEnvironment | undefined,
  ): Promise<Result> {
    const actor = await identity.readActor(request, environment);
    if (!actor) throw administrationPermissionRequired();
    return runInTransaction((transaction) => operation(actor, transaction));
  }

  return Object.freeze({
    listPublishers(request, query, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.listPublishers(
          actor,
          transaction,
          query,
        ),
        environment,
      );
    },

    getPublisher(request, publisherId, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.getPublisher(
          actor,
          transaction,
          publisherId,
        ),
        environment,
      );
    },

    listPunishments(request, publisherId, query, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.listPunishments(
          actor,
          transaction,
          publisherId,
          query,
        ),
        environment,
      );
    },

    listReleases(request, publisherId, query, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.listReleases(
          actor,
          transaction,
          publisherId,
          query,
        ),
        environment,
      );
    },

    listRoleHistory(request, publisherId, query, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.listRoleHistory(
          actor,
          transaction,
          publisherId,
          query,
        ),
        environment,
      );
    },

    setStatus(request, command, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.setStatus(actor, transaction, command),
        environment,
      );
    },

    grantRole(request, command, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.grantRole(actor, transaction, command),
        environment,
      );
    },

    revokeRole(request, command, environment) {
      return withActor(
        request,
        (actor, transaction) => administration.revokeRole(actor, transaction, command),
        environment,
      );
    },
  });
}
