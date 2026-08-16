import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import {
  workshopPrivateObjectCleanupReprocessDataSchemaV1,
  workshopPublicationCleanupReprocessDataSchemaV1,
  workshopUploadCleanupReprocessDataSchemaV1,
  type CleanupReprocessCommandV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopPrivateObjectCleanupReadModelV1,
  type WorkshopPrivateObjectCleanupReprocessDataV1,
  type WorkshopPublicationCleanupReadModelV1,
  type WorkshopPublicationCleanupReprocessDataV1,
  type WorkshopUploadCleanupReadModelV1,
  type WorkshopUploadCleanupReprocessDataV1,
} from '@/modules/administration/domain';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server';
import {
  requireWorkshopCapability,
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import { commitWorkshopProfileMutation } from '@/modules/identity/server';
import {
  resolveWorkshopDeploymentEnvironmentVariable,
} from '@/platform/runtime-environment';

import type {
  WorkshopCleanupAdministrationPersistence,
} from './cleanup-administration-persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopCleanupReprocessOutcome<Data> = Readonly<{
  data: Data;
  created: boolean;
}>;

export type WorkshopCleanupAdministrationRequestService = Readonly<{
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
}>;

export type CreateWorkshopCleanupAdministrationRequestServiceOptions<Transaction> = Readonly<{
  identity: WorkshopRequestIdentity<Transaction>;
  persistence: WorkshopCleanupAdministrationPersistence<Transaction>;
  generateOutboxId?: () => string;
  now?: () => Date;
  deferOutbox?: (outboxId: string, environment: WorkshopEnvironment) => void;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop cleanup administration',
  );
}

function deploymentEnvironment(environment: WorkshopEnvironment) {
  return resolveWorkshopDeploymentEnvironmentVariable(
    environment,
    'DAOYUAN_ENVIRONMENT',
  );
}

export function createWorkshopCleanupAdministrationRequestService<Transaction>(
  options: CreateWorkshopCleanupAdministrationRequestServiceOptions<Transaction>,
): WorkshopCleanupAdministrationRequestService {
  const generateOutboxId = options.generateOutboxId ?? uuidV7;
  const now = options.now ?? (() => new Date());
  const deferOutbox = options.deferOutbox ?? deferWorkshopCleanupOutbox;

  async function withCleanupRead<Result>(
    request: Request,
    environment: WorkshopEnvironment,
    read: (
      transaction: Transaction,
      target: 'preview' | 'production',
      observedAt: Date,
    ) => Promise<Result>,
  ): Promise<Result> {
    const target = deploymentEnvironment(environment);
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
    const target = deploymentEnvironment(environment);
    const observedAt = now();
    const outboxId = generateOutboxId();
    const outcome = await options.identity.withMutationActor(
      request,
      async (actor, transaction) => {
        requireWorkshopCapability(actor, 'manage_cleanup');
        return commitWorkshopProfileMutation(await mutate(transaction, {
          actor,
          clientRequestId,
          outboxId,
          environment: target,
          now: observedAt,
        }));
      },
      environment,
    );
    const created = outcome.result.createdOutboxId !== null;
    if (created) {
      deferOutbox(outcome.result.createdOutboxId!, environment);
    }
    return Object.freeze({ data: outcome.result.data, created });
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
  });
}
