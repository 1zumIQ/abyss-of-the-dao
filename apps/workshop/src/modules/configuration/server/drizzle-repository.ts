import 'server-only';

import {
  and,
  asc,
  desc,
  eq,
  gt,
  lt,
  or,
  sql,
} from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { workshopConfigurations } from '@/platform/database/schema';

import type {
  WorkshopConfigurationRepository,
  WorkshopConfigurationStoredRecord,
} from './repository';

function project(row: typeof workshopConfigurations.$inferSelect): WorkshopConfigurationStoredRecord {
  return Object.freeze(row);
}

export function createDrizzleWorkshopConfigurationRepository():
WorkshopConfigurationRepository<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async listOwnedPage(transaction, ownerProfileId, input) {
      const cursorUpdatedAt = sql<string>`to_char(
        ${workshopConfigurations.updatedAt} at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )`;
      const afterUpdatedAt = input.after
        ? sql<Date>`${input.after.updatedAt}::timestamptz`
        : null;
      const rows = await transaction.select({
        configurationId: workshopConfigurations.configurationId,
        revision: workshopConfigurations.revision,
        coreVersion: workshopConfigurations.coreVersion,
        cardManifestHash: workshopConfigurations.cardManifestHash,
        enabledComponentCount: workshopConfigurations.enabledComponentCount,
        activePackageCount: workshopConfigurations.activePackageCount,
        createdAt: workshopConfigurations.createdAt,
        updatedAt: workshopConfigurations.updatedAt,
        cursorUpdatedAt,
      }).from(workshopConfigurations)
        .where(and(
          eq(workshopConfigurations.ownerProfileId, ownerProfileId),
          input.after && afterUpdatedAt
            ? or(
                lt(workshopConfigurations.updatedAt, afterUpdatedAt),
                and(
                  eq(workshopConfigurations.updatedAt, afterUpdatedAt),
                  gt(
                    workshopConfigurations.configurationId,
                    input.after.configurationId,
                  ),
                ),
              )
            : undefined,
        ))
        .orderBy(
          desc(workshopConfigurations.updatedAt),
          asc(workshopConfigurations.configurationId),
        )
        .limit(input.limit + 1);
      const selected = rows.slice(0, input.limit);
      const last = rows.length > input.limit ? selected.at(-1) : undefined;
      return Object.freeze({
        records: Object.freeze(selected.map(({ cursorUpdatedAt: _cursor, ...row }) => (
          Object.freeze(row)
        ))),
        nextPosition: last ? Object.freeze({
          updatedAt: last.cursorUpdatedAt,
          configurationId: last.configurationId,
        }) : null,
      });
    },

    async readOwnedUsage(transaction, ownerProfileId) {
      const [usage] = await transaction.select({
        activeConfigurationCount: sql<number>`count(*)::integer`,
        persistedEnvelopeBytes: sql<number>`coalesce(sum(
          ${workshopConfigurations.rootIntentBytes}
          + ${workshopConfigurations.closureBytes}
        ), 0)::double precision`,
      }).from(workshopConfigurations)
        .where(eq(workshopConfigurations.ownerProfileId, ownerProfileId));
      if (!usage) throw new Error('Workshop configuration usage query returned no row');
      return Object.freeze(usage);
    },

    async findOwned(transaction, ownerProfileId, configurationId) {
      const [row] = await transaction.select().from(workshopConfigurations).where(and(
        eq(workshopConfigurations.ownerProfileId, ownerProfileId),
        eq(workshopConfigurations.configurationId, configurationId),
      )).limit(1);
      return row ? project(row) : null;
    },

    async insert(transaction, record) {
      const [row] = await transaction.insert(workshopConfigurations).values(record).returning();
      if (!row) throw new Error('Workshop configuration insert returned no row');
      return project(row);
    },

    async replaceIfRevision(transaction, input) {
      const [row] = await transaction.update(workshopConfigurations).set({
        ...input.replacement,
        revision: input.expectedRevision + 1,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      }).where(and(
        eq(workshopConfigurations.ownerProfileId, input.ownerProfileId),
        eq(workshopConfigurations.configurationId, input.configurationId),
        eq(workshopConfigurations.revision, input.expectedRevision),
      )).returning();
      return row ? project(row) : null;
    },

    async deleteIfRevision(transaction, input) {
      const rows = await transaction.delete(workshopConfigurations).where(and(
        eq(workshopConfigurations.ownerProfileId, input.ownerProfileId),
        eq(workshopConfigurations.configurationId, input.configurationId),
        eq(workshopConfigurations.revision, input.expectedRevision),
      )).returning({ configurationId: workshopConfigurations.configurationId });
      return rows.length === 1;
    },
  });
}
