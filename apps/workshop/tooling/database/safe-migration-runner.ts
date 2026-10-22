import { z } from 'zod';

import {
  assertWorkshopMigrationTargetSafe,
  workshopMigrationJournalDdl,
  workshopMigrationJournalSql,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
} from './migration-plumbing';
import {
  reconcileWorkshopMigrationJournal,
  WorkshopMigrationError,
  type WorkshopMigration,
  type WorkshopMigrationPhase,
  type WorkshopMigrationPlan,
} from './migration-contract';

export type WorkshopMigrationQueryResult = Readonly<{
  rows: readonly unknown[];
}>;

export type WorkshopMigrationSession = Readonly<{
  query: (
    text: string,
    values?: readonly unknown[],
  ) => Promise<WorkshopMigrationQueryResult>;
}>;

export type WorkshopMigrationRunResult = Readonly<{
  applied: readonly string[];
  alreadyAppliedCount: number;
}>;

export type WorkshopMigrationRunInput = Readonly<{
  expectedDatabaseName: string;
  /** Application migrations use an already provisioned, owned drizzle schema. */
  migrationRole?: string;
  plan: WorkshopMigrationPlan;
}>;

const statePreflightSchema = z.object({
  journalExists: z.boolean(),
  hasWorkshopObjects: z.boolean(),
  hasBaselineSentinel: z.boolean(),
  hasIntegritySentinel: z.boolean(),
}).strict();

const lockResultSchema = z.object({ acquired: z.boolean() }).strict();
const unlockResultSchema = z.object({ released: z.boolean() }).strict();

export const workshopMigrationTimeouts: Readonly<Record<
  WorkshopMigrationPhase,
  Readonly<{
    statement: string;
    transaction: string;
  }>
>> = Object.freeze({
  baseline: Object.freeze({ statement: '5min', transaction: '15min' }),
  integrity: Object.freeze({ statement: '5min', transaction: '15min' }),
  expand: Object.freeze({ statement: '60s', transaction: '3min' }),
  backfill: Object.freeze({ statement: '2min', transaction: '5min' }),
  validate: Object.freeze({ statement: '5min', transaction: '10min' }),
  contract: Object.freeze({ statement: '60s', transaction: '3min' }),
  rebaseline: Object.freeze({ statement: '5min', transaction: '15min' }),
});

const advisoryLockKeys = [1_768_199_543, 1_297_501_266] as const;

const statePreflightSql = `
SELECT
  to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "journalExists",
  to_regclass('public.workshop_publisher_profiles') IS NOT NULL
    AS "hasBaselineSentinel",
  to_regprocedure('public.workshop_guard_profile_identity()') IS NOT NULL
    AS "hasIntegritySentinel",
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS relation
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
    UNION ALL
    SELECT 1
    FROM pg_catalog.pg_proc AS function
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = function.pronamespace
    WHERE namespace.nspname = 'public'
      AND function.proname LIKE 'workshop\\_%' ESCAPE '\\'
    UNION ALL
    SELECT 1
    FROM pg_catalog.pg_type AS type
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = type.typnamespace
    WHERE namespace.nspname = 'public'
      AND type.typname LIKE 'workshop\\_%' ESCAPE '\\'
  ) AS "hasWorkshopObjects"
`;

const journalRowsSql = workshopMigrationJournalSql;

const createJournalSql = workshopMigrationJournalDdl;

async function readSingleRow(
  session: WorkshopMigrationSession,
  sql: string,
): Promise<unknown> {
  const result = await session.query(sql);
  if (result.rows.length !== 1) {
    throw new WorkshopMigrationError(
      'target-incompatible',
      'database preflight returned an unexpected result',
    );
  }
  return result.rows[0];
}

async function assertCompatibleTarget(
  session: WorkshopMigrationSession,
  expectedDatabaseName: string,
  migrationRole?: string,
): Promise<void> {
  let identity: z.infer<typeof workshopTargetIdentitySchema>;
  try {
    identity = workshopTargetIdentitySchema.parse(
      await readSingleRow(session, workshopTargetIdentitySql),
    );
  } catch (error) {
    if (error instanceof WorkshopMigrationError) {
      throw error;
    }
    throw new WorkshopMigrationError(
      'target-incompatible',
      'database identity preflight could not be verified',
      { cause: error },
    );
  }
  try {
    assertWorkshopMigrationTargetSafe(identity, expectedDatabaseName);
  } catch {
    throw new WorkshopMigrationError(
      'target-incompatible',
      'database identity, PostgreSQL major, schema, or write capability differs',
    );
  }
  if (
    !identity.hasPublicUsage
    || !identity.hasPublicCreate
    || (migrationRole === undefined && !identity.hasDatabaseCreate)
  ) {
    throw new WorkshopMigrationError(
      'target-incompatible',
      'database identity, PostgreSQL major, schema, or write capability differs',
    );
  }
  if (migrationRole !== undefined) {
    const result = await session.query(`SELECT EXISTS (
      SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle'
      AND nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
    ) AS owned`);
    if (identity.currentRole !== migrationRole
      || !z.object({ owned: z.literal(true) }).safeParse(result.rows[0]).success) {
      throw new WorkshopMigrationError('target-incompatible', 'Migration role must own the pre-provisioned drizzle schema');
    }
  }
}

async function readDatabaseState(session: WorkshopMigrationSession) {
  let state: z.infer<typeof statePreflightSchema>;
  try {
    state = statePreflightSchema.parse(await readSingleRow(session, statePreflightSql));
  } catch (error) {
    if (error instanceof WorkshopMigrationError) {
      throw error;
    }
    throw new WorkshopMigrationError(
      'unknown-lineage',
      'database migration state could not be verified',
      { cause: error },
    );
  }
  if (!state.journalExists) {
    return {
      rows: [] as readonly unknown[],
      hasWorkshopObjects: state.hasWorkshopObjects,
      hasBaselineSentinel: state.hasBaselineSentinel,
      hasIntegritySentinel: state.hasIntegritySentinel,
    };
  }
  try {
    const journal = await session.query(journalRowsSql);
    return {
      rows: journal.rows,
      hasWorkshopObjects: state.hasWorkshopObjects,
      hasBaselineSentinel: state.hasBaselineSentinel,
      hasIntegritySentinel: state.hasIntegritySentinel,
    };
  } catch {
    throw new WorkshopMigrationError(
      'unknown-lineage',
      'database migration journal could not be read',
    );
  }
}

async function reconcileDatabase(
  session: WorkshopMigrationSession,
  plan: WorkshopMigrationPlan,
) {
  const state = await readDatabaseState(session);
  const reconciliation = reconcileWorkshopMigrationJournal(
    plan,
    state.rows,
    state.hasWorkshopObjects,
  );
  if (
    (reconciliation.appliedCount > 0 && !state.hasBaselineSentinel)
    || (reconciliation.appliedCount > 1 && !state.hasIntegritySentinel)
  ) {
    throw new WorkshopMigrationError(
      'unknown-lineage',
      'database migration journal and schema sentinels differ',
    );
  }
  return reconciliation;
}

async function setLocalTimeouts(
  session: WorkshopMigrationSession,
  migration: WorkshopMigration,
): Promise<void> {
  const timeout = workshopMigrationTimeouts[migration.phase];
  await session.query(
    `SELECT
      set_config('lock_timeout', $1, true),
      set_config('statement_timeout', $2, true),
      set_config('idle_in_transaction_session_timeout', $3, true),
      set_config('transaction_timeout', $4, true)`,
    ['5s', timeout.statement, '30s', timeout.transaction],
  );
}

async function applyMigration(
  session: WorkshopMigrationSession,
  plan: WorkshopMigrationPlan,
  index: number,
  schemaPreProvisioned: boolean,
): Promise<void> {
  const migration = plan[index];
  if (migration === undefined) {
    throw new WorkshopMigrationError(
      'migration-postcondition-failed',
      'migration plan index is invalid',
    );
  }
  await session.query('BEGIN');
  try {
    await session.query('SET LOCAL search_path TO public, pg_catalog, pg_temp');
    await setLocalTimeouts(session, migration);
    const before = await reconcileDatabase(session, plan);
    if (before.appliedCount !== index) {
      throw new WorkshopMigrationError(
        'migration-postcondition-failed',
        'database journal changed while the migration lock was held',
      );
    }

    if (!schemaPreProvisioned) await session.query('CREATE SCHEMA IF NOT EXISTS drizzle');
    await session.query(createJournalSql);
    for (const statement of migration.statements) {
      await session.query(statement);
    }
    await session.query(
      `INSERT INTO drizzle.__workshop_migrations (hash, created_at)
       VALUES ($1, $2::bigint)`,
      [migration.hash, String(migration.folderMillis)],
    );

    const after = await reconcileDatabase(session, plan);
    if (after.appliedCount !== index + 1) {
      throw new WorkshopMigrationError(
        'migration-postcondition-failed',
        `journal did not record migration ${migration.tag}`,
      );
    }
    await session.query('COMMIT');
  } catch (error) {
    try {
      await session.query('ROLLBACK');
    } catch {
      // The caller destroys a failed PoolClient; a disconnected backend also releases the lock.
    }
    if (error instanceof WorkshopMigrationError) {
      throw error;
    }
    throw new WorkshopMigrationError(
      'migration-execution-failed',
      `migration ${migration.tag} did not commit`,
      { cause: error },
    );
  }
}

async function acquireMigrationLock(session: WorkshopMigrationSession): Promise<void> {
  let result: z.infer<typeof lockResultSchema>;
  try {
    result = lockResultSchema.parse(
      await readSingleRow(
        session,
        `SELECT pg_try_advisory_lock(
          ${advisoryLockKeys[0]},
          ${advisoryLockKeys[1]}
        ) AS "acquired"`,
      ),
    );
  } catch (error) {
    if (error instanceof WorkshopMigrationError) {
      throw error;
    }
    throw new WorkshopMigrationError(
      'lock-unavailable',
      'migration mutex could not be acquired',
      { cause: error },
    );
  }
  if (!result.acquired) {
    throw new WorkshopMigrationError(
      'lock-unavailable',
      'another Workshop migration runner holds the mutex',
    );
  }
}

async function releaseMigrationLock(session: WorkshopMigrationSession): Promise<void> {
  try {
    const result = unlockResultSchema.parse(
      await readSingleRow(
        session,
        `SELECT pg_advisory_unlock(
          ${advisoryLockKeys[0]},
          ${advisoryLockKeys[1]}
        ) AS "released"`,
      ),
    );
    if (!result.released) {
      throw new Error('lock was not held');
    }
  } catch {
    throw new WorkshopMigrationError(
      'migration-lock-release-failed',
      'migration mutex release could not be verified',
    );
  }
}

export async function runWorkshopMigrations(
  session: WorkshopMigrationSession,
  input: WorkshopMigrationRunInput,
): Promise<WorkshopMigrationRunResult> {
  await assertCompatibleTarget(session, input.expectedDatabaseName, input.migrationRole);
  await acquireMigrationLock(session);

  let result: WorkshopMigrationRunResult | undefined;
  let failure: WorkshopMigrationError | undefined;
  try {
    await session.query('SET search_path TO public, pg_catalog, pg_temp');
    const initial = await reconcileDatabase(session, input.plan);
    const applied: string[] = [];
    for (let index = initial.appliedCount; index < input.plan.length; index += 1) {
      await applyMigration(session, input.plan, index, input.migrationRole !== undefined);
      applied.push(input.plan[index]!.tag);
    }
    const finalState = await reconcileDatabase(session, input.plan);
    if (finalState.appliedCount !== input.plan.length) {
      throw new WorkshopMigrationError(
        'migration-postcondition-failed',
        'database journal does not equal the repository plan',
      );
    }
    result = Object.freeze({
      applied: Object.freeze(applied),
      alreadyAppliedCount: initial.appliedCount,
    });
  } catch (error) {
    failure = error instanceof WorkshopMigrationError
      ? error
      : new WorkshopMigrationError(
        'migration-execution-failed',
        'migration runner stopped before completion',
      );
  }

  try {
    await releaseMigrationLock(session);
  } catch (error) {
    failure ??= error as WorkshopMigrationError;
  }
  if (failure !== undefined) {
    throw failure;
  }
  return result!;
}
