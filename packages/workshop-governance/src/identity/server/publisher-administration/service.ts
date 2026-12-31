import 'server-only';

import {
  WorkshopPublisherAdministrationError,
  grantWorkshopPublisherRoleCommandSchemaV1,
  requireWorkshopCapability,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopRoleGrantIdSchema,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherWorksQueryV1,
  type ListWorkshopPublishersQueryV1,
  type WorkshopActor,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherWorksReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopPublisherAdministrationPersistence,
} from './persistence';

type WorkshopPublisherAdministrationIdGenerator = () => string;
type WorkshopPublisherAdministrationClock = () => Date;

function currentTime(now: WorkshopPublisherAdministrationClock): Date {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TypeError('Workshop publisher administration clock returned an invalid date');
  }
  return new Date(value);
}

/**
 * A read requires the `manage_roles` capability of its actor, whom the caller read in the same
 * snapshot. Persistence re-reads the actor of a mutation under its locks and owns that check.
 */
export function createWorkshopPublisherAdministrationService<Transaction>(
  persistence: WorkshopPublisherAdministrationPersistence<Transaction>,
  generateId: WorkshopPublisherAdministrationIdGenerator = uuidV7,
  now: WorkshopPublisherAdministrationClock = () => new Date(),
) {
  function readAsRoleManager<Result>(actor: WorkshopActor, read: () => Promise<Result>): Promise<Result> {
    return runPromise(Effect.gen(function* () {
      requireWorkshopCapability(actor, 'manage_roles');
      return yield* awaitPort(read());
    }));
  }

  /** The same for one publisher, who must exist. */
  function readPublisherAsRoleManager<Result>(
    actor: WorkshopActor,
    read: () => Promise<Result | null>,
  ): Promise<Result> {
    return runPromise(Effect.gen(function* () {
      const found = yield* awaitPort(readAsRoleManager(actor, read));
      if (found === null) {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'The Workshop publisher does not exist',
        );
      }
      return found;
    }));
  }

  return Object.freeze({
    listPublishers(
      actor: WorkshopActor,
      transaction: Transaction,
      query: ListWorkshopPublishersQueryV1,
    ): Promise<WorkshopPublisherListReadModelV1> {
      return readAsRoleManager(actor, () => persistence.listPublishers(transaction, query));
    },

    getPublisher(
      actor: WorkshopActor,
      transaction: Transaction,
      publisherId: string,
    ): Promise<WorkshopPublisherDetailReadModelV1> {
      return readPublisherAsRoleManager(actor, () => (
        persistence.getPublisher(transaction, actor.profileId, publisherId)
      ));
    },

    listPunishments(
      actor: WorkshopActor,
      transaction: Transaction,
      publisherId: string,
      query: ListWorkshopAdminHistoryQueryV1,
    ): Promise<WorkshopPublisherPunishmentHistoryReadModelV1> {
      return readPublisherAsRoleManager(actor, () => (
        persistence.listPunishments(transaction, publisherId, query)
      ));
    },

    listWorks(
      actor: WorkshopActor,
      transaction: Transaction,
      publisherId: string,
      query: ListWorkshopPublisherWorksQueryV1,
    ): Promise<WorkshopPublisherWorksReadModelV1> {
      return readPublisherAsRoleManager(actor, () => (
        persistence.listWorks(transaction, publisherId, query)
      ));
    },

    listRoleHistory(
      actor: WorkshopActor,
      transaction: Transaction,
      publisherId: string,
      query: ListWorkshopAdminHistoryQueryV1,
    ): Promise<WorkshopPublisherRoleHistoryReadModelV1> {
      return readPublisherAsRoleManager(actor, () => (
        persistence.listRoleHistory(transaction, publisherId, query)
      ));
    },

    setStatus(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      return runPromise(Effect.gen(function* () {
        const command = setWorkshopPublisherStatusCommandSchemaV1.parse(input);
        return yield* awaitPort(persistence.setStatus(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createOccurredAt: () => currentTime(now),
        }));
      }));
    },

    grantRole(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      return runPromise(Effect.gen(function* () {
        const command = grantWorkshopPublisherRoleCommandSchemaV1.parse(input);
        return yield* awaitPort(persistence.mutateRole(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createRoleGrantId: () => workshopRoleGrantIdSchema.parse(generateId()),
          createOccurredAt: () => currentTime(now),
        }));
      }));
    },

    revokeRole(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      return runPromise(Effect.gen(function* () {
        const command = revokeWorkshopPublisherRoleCommandSchemaV1.parse(input);
        return yield* awaitPort(persistence.mutateRole(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createRoleGrantId: () => workshopRoleGrantIdSchema.parse(generateId()),
          createOccurredAt: () => currentTime(now),
        }));
      }));
    },
  });
}

export type WorkshopPublisherAdministrationService<Transaction> = ReturnType<
  typeof createWorkshopPublisherAdministrationService<Transaction>
>;
