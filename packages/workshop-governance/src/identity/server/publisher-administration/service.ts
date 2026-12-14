import 'server-only';

import {
  WorkshopPublisherAdministrationError,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherWorksQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopRoleGrantIdSchema,
  type WorkshopActor,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherWorksReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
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
 * Persistence re-reads the actor inside each transaction and owns the
 * `manage_roles` check for every read and mutation.
 */
export function createWorkshopPublisherAdministrationService<Transaction>(
  persistence: WorkshopPublisherAdministrationPersistence<Transaction>,
  generateId: WorkshopPublisherAdministrationIdGenerator = uuidV7,
  now: WorkshopPublisherAdministrationClock = () => new Date(),
) {
  return Object.freeze({
    listPublishers(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherListReadModelV1> {
      return runPromise(Effect.gen(function* () {
        const query = listWorkshopPublishersQuerySchemaV1.parse(input);
        return yield* awaitPort(persistence.listPublishers(transaction, actor.profileId, query));
      }));
    },

    getPublisher(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
    ): Promise<WorkshopPublisherDetailReadModelV1> {
      return runPromise(Effect.gen(function* () {
        const publisherId = publisherIdSchema.parse(rawPublisherId);
        const publisher = yield* awaitPort(persistence.getPublisher(
          transaction,
          actor.profileId,
          publisherId,
        ));
        if (!publisher) {
          throw new WorkshopPublisherAdministrationError(
            'PUBLISHER_NOT_FOUND',
            'The Workshop publisher does not exist',
          );
        }
        return publisher;
      }));
    },

    listPunishments(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherPunishmentHistoryReadModelV1> {
      return runPromise(Effect.gen(function* () {
        const publisherId = publisherIdSchema.parse(rawPublisherId);
        const query = listWorkshopAdminHistoryQuerySchemaV1.parse(rawQuery);
        const history = yield* awaitPort(persistence.listPunishments(
          transaction,
          actor.profileId,
          publisherId,
          query,
        ));
        if (!history) {
          throw new WorkshopPublisherAdministrationError(
            'PUBLISHER_NOT_FOUND',
            'The Workshop publisher does not exist',
          );
        }
        return history;
      }));
    },

    listWorks(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherWorksReadModelV1> {
      return runPromise(Effect.gen(function* () {
        const publisherId = publisherIdSchema.parse(rawPublisherId);
        const query = listWorkshopPublisherWorksQuerySchemaV1.parse(rawQuery);
        const works = yield* awaitPort(persistence.listWorks(
          transaction,
          actor.profileId,
          publisherId,
          query,
        ));
        if (!works) {
          throw new WorkshopPublisherAdministrationError(
            'PUBLISHER_NOT_FOUND',
            'The Workshop publisher does not exist',
          );
        }
        return works;
      }));
    },

    listRoleHistory(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherRoleHistoryReadModelV1> {
      return runPromise(Effect.gen(function* () {
        const publisherId = publisherIdSchema.parse(rawPublisherId);
        const query = listWorkshopAdminHistoryQuerySchemaV1.parse(rawQuery);
        const history = yield* awaitPort(persistence.listRoleHistory(
          transaction,
          actor.profileId,
          publisherId,
          query,
        ));
        if (!history) {
          throw new WorkshopPublisherAdministrationError(
            'PUBLISHER_NOT_FOUND',
            'The Workshop publisher does not exist',
          );
        }
        return history;
      }));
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
