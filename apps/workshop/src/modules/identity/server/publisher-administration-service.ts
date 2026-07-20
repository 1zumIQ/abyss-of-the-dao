import 'server-only';

import {
  WorkshopPublisherAdministrationError,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherReleasesQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  requireWorkshopCapability,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopPublisherAdminMutationResultSchemaV1,
  workshopPublisherDetailReadModelSchemaV1,
  workshopPublisherListReadModelSchemaV1,
  workshopPublisherPunishmentHistoryReadModelSchemaV1,
  workshopPublisherReleaseHistoryReadModelSchemaV1,
  workshopPublisherRoleHistoryReadModelSchemaV1,
  workshopRoleGrantIdSchema,
  type WorkshopActor,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';
import { publisherIdSchema } from '@/modules/content/domain';
import { v7 as uuidV7 } from 'uuid';

import type {
  WorkshopPublisherAdministrationPersistence,
} from './publisher-administration-persistence';

export type WorkshopPublisherAdministrationIdGenerator = () => string;
export type WorkshopPublisherAdministrationClock = () => Date;

function currentTime(now: WorkshopPublisherAdministrationClock): Date {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TypeError('Workshop publisher administration clock returned an invalid date');
  }
  return new Date(value);
}

export function createWorkshopPublisherAdministrationService<Transaction>(
  persistence: WorkshopPublisherAdministrationPersistence<Transaction>,
  generateId: WorkshopPublisherAdministrationIdGenerator = uuidV7,
  now: WorkshopPublisherAdministrationClock = () => new Date(),
) {
  function authorize(actor: WorkshopActor): void {
    requireWorkshopCapability(actor, 'manage_roles');
  }

  return Object.freeze({
    async listPublishers(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherListReadModelV1> {
      authorize(actor);
      const query = listWorkshopPublishersQuerySchemaV1.parse(input);
      return workshopPublisherListReadModelSchemaV1.parse(
        await persistence.listPublishers(transaction, actor.profileId, query),
      );
    },

    async getPublisher(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
    ): Promise<WorkshopPublisherDetailReadModelV1> {
      authorize(actor);
      const publisherId = publisherIdSchema.parse(rawPublisherId);
      const publisher = await persistence.getPublisher(
        transaction,
        actor.profileId,
        publisherId,
      );
      if (!publisher) {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'The Workshop publisher does not exist',
        );
      }
      return workshopPublisherDetailReadModelSchemaV1.parse(publisher);
    },

    async listPunishments(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherPunishmentHistoryReadModelV1> {
      authorize(actor);
      const publisherId = publisherIdSchema.parse(rawPublisherId);
      const query = listWorkshopAdminHistoryQuerySchemaV1.parse(rawQuery);
      const history = await persistence.listPunishments(
        transaction,
        actor.profileId,
        publisherId,
        query,
      );
      if (!history) {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'The Workshop publisher does not exist',
        );
      }
      return workshopPublisherPunishmentHistoryReadModelSchemaV1.parse(history);
    },

    async listReleases(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherReleaseHistoryReadModelV1> {
      authorize(actor);
      const publisherId = publisherIdSchema.parse(rawPublisherId);
      const query = listWorkshopPublisherReleasesQuerySchemaV1.parse(rawQuery);
      const history = await persistence.listReleases(
        transaction,
        actor.profileId,
        publisherId,
        query,
      );
      if (!history) {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'The Workshop publisher does not exist',
        );
      }
      return workshopPublisherReleaseHistoryReadModelSchemaV1.parse(history);
    },

    async listRoleHistory(
      actor: WorkshopActor,
      transaction: Transaction,
      rawPublisherId: unknown,
      rawQuery: unknown,
    ): Promise<WorkshopPublisherRoleHistoryReadModelV1> {
      authorize(actor);
      const publisherId = publisherIdSchema.parse(rawPublisherId);
      const query = listWorkshopAdminHistoryQuerySchemaV1.parse(rawQuery);
      const history = await persistence.listRoleHistory(
        transaction,
        actor.profileId,
        publisherId,
        query,
      );
      if (!history) {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'The Workshop publisher does not exist',
        );
      }
      return workshopPublisherRoleHistoryReadModelSchemaV1.parse(history);
    },

    async setStatus(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      const command = setWorkshopPublisherStatusCommandSchemaV1.parse(input);
      return workshopPublisherAdminMutationResultSchemaV1.parse(
        await persistence.setStatus(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createOccurredAt: () => currentTime(now),
        }),
      );
    },

    async grantRole(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      const command = grantWorkshopPublisherRoleCommandSchemaV1.parse(input);
      return workshopPublisherAdminMutationResultSchemaV1.parse(
        await persistence.mutateRole(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createRoleGrantId: () => workshopRoleGrantIdSchema.parse(generateId()),
          createOccurredAt: () => currentTime(now),
        }),
      );
    },

    async revokeRole(
      actor: WorkshopActor,
      transaction: Transaction,
      input: unknown,
    ): Promise<WorkshopPublisherAdminMutationResultV1> {
      const command = revokeWorkshopPublisherRoleCommandSchemaV1.parse(input);
      return workshopPublisherAdminMutationResultSchemaV1.parse(
        await persistence.mutateRole(transaction, {
          actorProfileId: actor.profileId,
          ...command.data,
          createRoleGrantId: () => workshopRoleGrantIdSchema.parse(generateId()),
          createOccurredAt: () => currentTime(now),
        }),
      );
    },
  });
}

export type WorkshopPublisherAdministrationService<Transaction> = ReturnType<
  typeof createWorkshopPublisherAdministrationService<Transaction>
>;
