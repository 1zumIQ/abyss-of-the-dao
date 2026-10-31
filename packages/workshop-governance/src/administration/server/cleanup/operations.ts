import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import {
  workshopPrivateObjectCleanupReprocessDataSchemaV1,
  workshopPublicationCleanupReprocessDataSchemaV1,
  workshopScriptReviewReportCleanupReprocessDataSchemaV1,
  workshopUploadCleanupReprocessDataSchemaV1,
  type CleanupReprocessCommandV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopScriptReviewReportCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopPrivateObjectCleanupReadModelV1,
  type WorkshopPrivateObjectCleanupReprocessDataV1,
  type WorkshopPublicationCleanupReadModelV1,
  type WorkshopPublicationCleanupReprocessDataV1,
  type WorkshopScriptReviewReportCleanupReadModelV1,
  type WorkshopScriptReviewReportCleanupReprocessDataV1,
  type WorkshopUploadCleanupReadModelV1,
  type WorkshopUploadCleanupReprocessDataV1,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  requireWorkshopCapability,
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedCallerLockedWorkshopMutation,
  type WorkshopCallerLockedRequestIdentity,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  resolveWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';

import type {
  WorkshopCleanupAdministrationPersistence,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopCleanupReprocessOutcome<Data> = Readonly<{
  data: Data;
  created: boolean;
}>;

export type WorkshopCleanupAdministration = Readonly<{
  listUploadCleanup: (
    request: Request,
    query: ListWorkshopUploadCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopUploadCleanupReadModelV1>;
  listPrivateObjectCleanup: (
    request: Request,
    query: ListWorkshopPrivateObjectCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPrivateObjectCleanupReadModelV1>;
  listPublicationCleanup: (
    request: Request,
    query: ListWorkshopPublicationCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublicationCleanupReadModelV1>;
  listScriptReviewReportCleanup: (
    request: Request,
    query: ListWorkshopScriptReviewReportCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopScriptReviewReportCleanupReadModelV1>;
  reprocessUploadCleanup: (
    request: Request,
    uploadIntentId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopUploadCleanupReprocessDataV1
  >>;
  reprocessPrivateObjectCleanup: (
    request: Request,
    privateObjectId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopPrivateObjectCleanupReprocessDataV1
  >>;
  reprocessPublicationCleanup: (
    request: Request,
    cleanupBatchId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopPublicationCleanupReprocessDataV1
  >>;
  reprocessScriptReviewReportCleanup: (
    request: Request,
    packageRecordId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopScriptReviewReportCleanupReprocessDataV1
  >>;
}>;

type WorkshopCleanupAdministrationOptions<Transaction> = Readonly<{
  identity: WorkshopRequestIdentity<Transaction>
    & WorkshopCallerLockedRequestIdentity<Transaction>;
  persistence: WorkshopCleanupAdministrationPersistence<Transaction>;
  generateOutboxId?: () => string;
  now?: () => Date;
  /** Publishes a committed cleanup outbox row without waiting for reconciliation. */
  deferOutbox: (outboxId: string, environment: WorkshopEnvironment) => void;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop cleanup administration',
  );
}

export function createWorkshopCleanupAdministration<Transaction>(
  options: WorkshopCleanupAdministrationOptions<Transaction>,
): WorkshopCleanupAdministration {
  const generateOutboxId = options.generateOutboxId ?? uuidV7;
  const now = options.now ?? (() => new Date());
  const { deferOutbox } = options;

  async function withCleanupRead<Result>(
    request: Request,
    environment: WorkshopEnvironment,
    read: (
      transaction: Transaction,
      target: 'preview' | 'production',
      observedAt: Date,
    ) => Promise<Result>,
  ): Promise<Result> {
    const target = resolveWorkshopDeploymentEnvironment(environment);
    const observedAt = now();
    const outcome = await options.identity.withExistingActor(
      request,
      async (actor, transaction) => {
        requireWorkshopCapability(actor, 'manage_cleanup');
        return read(transaction, target, observedAt);
      },
      environment,
    );
    if (!outcome) throw authenticationRequired();
    return outcome.result;
  }

  async function withCleanupMutation<Result>(
    request: Request,
    clientRequestId: string,
    environment: WorkshopEnvironment,
    mutate: (
      transaction: Transaction,
      record: Readonly<{
        actor: WorkshopActor;
        clientRequestId: string;
        outboxId: string;
        environment: 'preview' | 'production';
        now: Date;
      }>,
    ) => Promise<Readonly<{ data: Result; createdOutboxId: string | null }>>,
  ): Promise<WorkshopCleanupReprocessOutcome<Result>> {
    const target = resolveWorkshopDeploymentEnvironment(environment);
    const observedAt = now();
    const outboxId = generateOutboxId();
    const result = await runCommittedCallerLockedWorkshopMutation(
      options.identity,
      request,
      (actor, transaction) => {
        requireWorkshopCapability(actor, 'manage_cleanup');
        return mutate(transaction, {
          actor,
          clientRequestId,
          outboxId,
          environment: target,
          now: observedAt,
        });
      },
      environment,
    );
    const created = result.createdOutboxId !== null;
    if (created) {
      deferOutbox(result.createdOutboxId!, environment);
    }
    return Object.freeze({ data: result.data, created });
  }

  return Object.freeze({
    listUploadCleanup(request, query, environment = process.env) {
      return withCleanupRead(request, environment, (transaction, target, observedAt) => (
        options.persistence.listUploadCleanup(transaction, target, observedAt, query)
      ));
    },

    listPrivateObjectCleanup(request, query, environment = process.env) {
      return withCleanupRead(request, environment, (transaction, target, observedAt) => (
        options.persistence.listPrivateObjectCleanup(transaction, target, observedAt, query)
      ));
    },

    listPublicationCleanup(request, query, environment = process.env) {
      return withCleanupRead(request, environment, (transaction, target, observedAt) => (
        options.persistence.listPublicationCleanup(transaction, target, observedAt, query)
      ));
    },

    listScriptReviewReportCleanup(request, query, environment = process.env) {
      return withCleanupRead(request, environment, (transaction, target, observedAt) => (
        options.persistence.listScriptReviewReportCleanup(transaction, target, observedAt, query)
      ));
    },

    reprocessUploadCleanup(
      request,
      uploadIntentId,
      command,
      environment = process.env,
    ) {
      return withCleanupMutation(
        request,
        command.data.clientRequestId,
        environment,
        async (transaction, record) => {
          const registration = await options.persistence.reprocessUploadCleanup(
            transaction,
            uploadIntentId,
            record,
          );
          return Object.freeze({
            ...registration,
            data: workshopUploadCleanupReprocessDataSchemaV1.parse(registration.data),
          });
        },
      );
    },

    reprocessPrivateObjectCleanup(
      request,
      privateObjectId,
      command,
      environment = process.env,
    ) {
      return withCleanupMutation(
        request,
        command.data.clientRequestId,
        environment,
        async (transaction, record) => {
          const registration = await options.persistence.reprocessPrivateObjectCleanup(
            transaction,
            privateObjectId,
            record,
          );
          return Object.freeze({
            ...registration,
            data: workshopPrivateObjectCleanupReprocessDataSchemaV1.parse(
              registration.data,
            ),
          });
        },
      );
    },

    reprocessPublicationCleanup(
      request,
      cleanupBatchId,
      command,
      environment = process.env,
    ) {
      return withCleanupMutation(
        request,
        command.data.clientRequestId,
        environment,
        async (transaction, record) => {
          const registration = await options.persistence.reprocessPublicationCleanup(
            transaction,
            cleanupBatchId,
            record,
          );
          return Object.freeze({
            ...registration,
            data: workshopPublicationCleanupReprocessDataSchemaV1.parse(
              registration.data,
            ),
          });
        },
      );
    },

    reprocessScriptReviewReportCleanup(
      request,
      packageRecordId,
      command,
      environment = process.env,
    ) {
      return withCleanupMutation(
        request,
        command.data.clientRequestId,
        environment,
        async (transaction, record) => {
          const registration = await options.persistence.reprocessScriptReviewReportCleanup(
            transaction,
            packageRecordId,
            record,
          );
          return Object.freeze({
            ...registration,
            data: workshopScriptReviewReportCleanupReprocessDataSchemaV1.parse(
              registration.data,
            ),
          });
        },
      );
    },
  });
}
