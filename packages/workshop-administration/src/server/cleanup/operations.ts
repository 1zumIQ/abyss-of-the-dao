import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import type {
  CleanupReprocessCommandV1,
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
} from '@daoyuan/workshop-administration/domain';
import { requireWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain';
import {
  rejectMissingWorkshopActor,
  runCommittedCallerLockedWorkshopMutation,
  type WorkshopCallerLockedRequestIdentity,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  resolveWorkshopDeploymentEnvironment,
  type WorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopCleanupAdministrationPersistence,
  WorkshopCleanupReprocessRecord,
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
  ) => Promise<WorkshopPrivateObjectCleanupReadModelV2>;
  listPublicationCleanup: (
    request: Request,
    query: ListWorkshopPublicationCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublicationCleanupReadModelV2>;
  listScriptReviewReportCleanup: (
    request: Request,
    query: ListWorkshopScriptReviewReportCleanupQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopScriptReviewReportCleanupReadModelV2>;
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
    WorkshopPrivateObjectCleanupReprocessDataV2
  >>;
  reprocessPublicationCleanup: (
    request: Request,
    cleanupBatchId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopPublicationCleanupReprocessDataV2
  >>;
  reprocessScriptReviewReportCleanup: (
    request: Request,
    packageRecordId: string,
    command: CleanupReprocessCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopCleanupReprocessOutcome<
    WorkshopScriptReviewReportCleanupReprocessDataV2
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

/** Why a cleanup request without a usable actor is rejected. */
const cleanupActorDenials = Object.freeze({
  authenticationRequired: 'A verified Discord session is required for Workshop cleanup administration',
  forbidden: 'Workshop cleanup administration permission is required',
});

export function createWorkshopCleanupAdministration<Transaction>(
  options: WorkshopCleanupAdministrationOptions<Transaction>,
): WorkshopCleanupAdministration {
  const generateOutboxId = options.generateOutboxId ?? uuidV7;
  const now = options.now ?? (() => new Date());
  const { deferOutbox } = options;

  function withCleanupRead<Result>(
    request: Request,
    environment: WorkshopEnvironment,
    read: (
      transaction: Transaction,
      target: WorkshopDeploymentEnvironment,
      observedAt: Date,
    ) => Promise<Result>,
  ): Promise<Result> {
    return runPromise(Effect.gen(function* () {
      const target = resolveWorkshopDeploymentEnvironment(environment);
      const observedAt = now();
      const outcome = yield* portStep(() => options.identity.withExistingActor(
        request,
        (actor, transaction) => runPromise(Effect.gen(function* () {
          requireWorkshopCapability(actor, 'manage_cleanup');
          return yield* portStep(() => read(transaction, target, observedAt));
        })),
        environment,
      ));
      if (!outcome) {
        return yield* portStep(() => rejectMissingWorkshopActor(request, cleanupActorDenials, environment));
      }
      return outcome.result;
    }));
  }

  function withCleanupMutation<Result>(
    request: Request,
    clientRequestId: string,
    environment: WorkshopEnvironment,
    mutate: (
      transaction: Transaction,
      record: WorkshopCleanupReprocessRecord,
    ) => Promise<Readonly<{ data: Result; createdOutboxId: string | null }>>,
  ): Promise<WorkshopCleanupReprocessOutcome<Result>> {
    return runPromise(Effect.gen(function* () {
      const target = resolveWorkshopDeploymentEnvironment(environment);
      const observedAt = now();
      const outboxId = generateOutboxId();
      const result = yield* portStep(() => runCommittedCallerLockedWorkshopMutation(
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
      ));
      if (result.createdOutboxId !== null) {
        deferOutbox(result.createdOutboxId, environment);
      }
      return Object.freeze({ data: result.data, created: result.createdOutboxId !== null });
    }));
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
        (transaction, record) => options.persistence.reprocessUploadCleanup(transaction, uploadIntentId, record),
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
        (transaction, record) => options.persistence.reprocessPrivateObjectCleanup(transaction, privateObjectId, record),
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
        (transaction, record) => options.persistence.reprocessPublicationCleanup(transaction, cleanupBatchId, record),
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
        (transaction, record) => options.persistence.reprocessScriptReviewReportCleanup(transaction, packageRecordId, record),
      );
    },
  });
}
