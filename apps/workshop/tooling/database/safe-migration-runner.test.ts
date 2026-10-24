import { describe, expect, it } from 'vitest';

import {
  type WorkshopMigration,
  type WorkshopMigrationPlan,
} from './migration-contract';
import { formatWorkshopMigrationFailure } from './migration-failure-report';
import {
  runWorkshopMigrations,
  WorkshopMigrationRunError,
  type WorkshopMigrationSession,
} from './safe-migration-runner';

type FakeJournalRow = {
  id: string;
  hash: string;
  createdAt: string;
};

type FakeTarget = {
  observedAt: string;
  serverVersion: string;
  serverVersionNum: string;
  currentSchema: string | null;
  currentDatabase: string;
  currentRole: string;
  inRecovery: boolean;
  transactionReadOnly: 'on' | 'off';
  hasPublicUsage: boolean;
  hasPublicCreate: boolean;
  hasDatabaseCreate: boolean;
  currentRoleOwnsDatabase: boolean;
  publicAclEntryCount: string;
  defaultAclEntryCount: string;
};

function migration(
  tag: string,
  folderMillis: number,
  phase: WorkshopMigration['phase'],
  statement: string,
  hashCharacter: string,
): WorkshopMigration {
  return Object.freeze({
    tag,
    folderMillis,
    phase,
    statements: Object.freeze([statement]),
    hash: hashCharacter.repeat(64),
  });
}

const plan: WorkshopMigrationPlan = Object.freeze([
  migration('baseline', 200, 'baseline', 'SELECT migration_one', 'a'),
  migration('integrity', 300, 'integrity', 'SELECT migration_two', 'b'),
]);

class FakeMigrationSession implements WorkshopMigrationSession {
  readonly operations: Array<{ text: string; values?: readonly unknown[] }> = [];
  target: FakeTarget = {
    observedAt: '2026-08-05T00:00:00.000Z',
    serverVersion: '17.10',
    serverVersionNum: '170010',
    currentSchema: 'public',
    currentDatabase: 'workshop_preview',
    currentRole: 'workshop_owner',
    inRecovery: false,
    transactionReadOnly: 'off',
    hasPublicUsage: true,
    hasPublicCreate: true,
    hasDatabaseCreate: true,
    currentRoleOwnsDatabase: true,
    publicAclEntryCount: '0',
    defaultAclEntryCount: '0',
  };
  journal: FakeJournalRow[] = [];
  journalExists = false;
  hasWorkshopObjects = false;
  hasBaselineSentinel = false;
  hasIntegritySentinel = false;
  lockAvailable = true;
  failStatement: string | undefined;
  /** Rejects COMMIT after applying it, like a connection lost before the acknowledgement. */
  loseCommitAcknowledgement = false;
  releaseLock = true;
  private transactionSnapshot:
    | {
      journal: FakeJournalRow[];
      journalExists: boolean;
      hasWorkshopObjects: boolean;
      hasBaselineSentinel: boolean;
      hasIntegritySentinel: boolean;
    }
    | undefined;
  private nextId = 1;

  async query(text: string, values?: readonly unknown[]) {
    const normalized = text.replaceAll(/\s+/gu, ' ').trim();
    this.operations.push({ text: normalized, ...(values === undefined ? {} : { values }) });

    if (normalized.includes("current_setting('server_version_num')")) {
      return { rows: [this.target] };
    }
    if (normalized.includes('pg_try_advisory_lock')) {
      return { rows: [{ acquired: this.lockAvailable }] };
    }
    if (normalized.includes('pg_advisory_unlock')) {
      return { rows: [{ released: this.releaseLock }] };
    }
    if (normalized.startsWith('SET ')) {
      return { rows: [] };
    }
    if (normalized.startsWith('SELECT set_config')) {
      return { rows: [{}] };
    }
    if (normalized.includes("to_regclass('drizzle.__workshop_migrations')")) {
      return {
        rows: [{
          journalExists: this.journalExists,
          hasWorkshopObjects: this.hasWorkshopObjects,
          hasBaselineSentinel: this.hasBaselineSentinel,
          hasIntegritySentinel: this.hasIntegritySentinel,
        }],
      };
    }
    if (normalized.includes('FROM drizzle.__workshop_migrations')) {
      const rows = this.journal.map((entry) => ({ ...entry }));
      if (normalized.includes('ORDER BY migration.id ASC')) {
        rows.sort((left, right) => Number(left.id) - Number(right.id));
      } else {
        rows.sort((left, right) => left.id.localeCompare(right.id));
      }
      return { rows };
    }
    if (normalized === 'BEGIN') {
      this.transactionSnapshot = {
        journal: this.journal.map((entry) => ({ ...entry })),
        journalExists: this.journalExists,
        hasWorkshopObjects: this.hasWorkshopObjects,
        hasBaselineSentinel: this.hasBaselineSentinel,
        hasIntegritySentinel: this.hasIntegritySentinel,
      };
      return { rows: [] };
    }
    if (normalized === 'COMMIT') {
      this.transactionSnapshot = undefined;
      if (this.loseCommitAcknowledgement) throw Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
      return { rows: [] };
    }
    if (normalized === 'ROLLBACK') {
      if (this.transactionSnapshot !== undefined) {
        this.journal = this.transactionSnapshot.journal;
        this.journalExists = this.transactionSnapshot.journalExists;
        this.hasWorkshopObjects = this.transactionSnapshot.hasWorkshopObjects;
        this.hasBaselineSentinel = this.transactionSnapshot.hasBaselineSentinel;
        this.hasIntegritySentinel = this.transactionSnapshot.hasIntegritySentinel;
        this.transactionSnapshot = undefined;
      }
      return { rows: [] };
    }
    if (normalized.startsWith('CREATE SCHEMA')) {
      return { rows: [] };
    }
    if (normalized.startsWith('CREATE TABLE')) {
      this.journalExists = true;
      return { rows: [] };
    }
    if (normalized.startsWith('INSERT INTO drizzle.__workshop_migrations')) {
      const id = Math.max(
        this.nextId,
        ...this.journal.map((entry) => Number(entry.id) + 1),
      );
      this.journal.push({
        id: String(id),
        hash: String(values?.[0]),
        createdAt: String(values?.[1]),
      });
      this.nextId = id + 1;
      return { rows: [] };
    }
    if (normalized === this.failStatement) {
      throw new Error('synthetic database failure');
    }
    if (normalized === 'SELECT migration_one') {
      this.hasWorkshopObjects = true;
      this.hasBaselineSentinel = true;
      return { rows: [] };
    }
    if (normalized === 'SELECT migration_two') {
      this.hasWorkshopObjects = true;
      this.hasIntegritySentinel = true;
      return { rows: [] };
    }
    if (normalized.startsWith('SELECT migration_')) {
      this.hasWorkshopObjects = true;
      return { rows: [] };
    }
    throw new Error(`Unexpected fake query: ${normalized}`);
  }

  persistentDdlOperations() {
    return this.operations.filter(({ text }) => (
      text.startsWith('CREATE SCHEMA')
      || text.startsWith('CREATE TABLE')
      || text.startsWith('INSERT INTO')
      || text.startsWith('SELECT migration_')
    ));
  }
}

function journalRow(id: number, migrationEntry: WorkshopMigration): FakeJournalRow {
  return {
    id: String(id),
    hash: migrationEntry.hash,
    createdAt: String(migrationEntry.folderMillis),
  };
}

describe('safe Workshop migration runner', () => {
  it('applies each pending migration in its own bounded transaction', async () => {
    const session = new FakeMigrationSession();

    const result = await runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    });

    expect(result).toEqual({
      applied: ['baseline', 'integrity'],
      alreadyAppliedCount: 0,
    });
    expect(session.journal).toEqual([
      journalRow(1, plan[0]!),
      journalRow(2, plan[1]!),
    ]);
    expect(session.operations.filter(({ text }) => text === 'BEGIN')).toHaveLength(2);
    expect(session.operations.filter(({ text }) => text === 'COMMIT')).toHaveLength(2);
    expect(session.operations.filter(({ text }) => text === 'ROLLBACK')).toHaveLength(0);
    const timeoutOperations = session.operations.filter(
      ({ text }) => text.startsWith('SELECT set_config'),
    );
    expect(timeoutOperations).toHaveLength(2);
    expect(timeoutOperations.map(({ values }) => values)).toEqual([
      ['5s', '5min', '30s', '15min'],
      ['5s', '5min', '30s', '15min'],
    ]);
    expect(session.operations.at(-1)?.text).toContain('pg_advisory_unlock');
  });

  it('keeps journal reconciliation numeric after the ninth migration', async () => {
    const longPlan: WorkshopMigrationPlan = Object.freeze(
      Array.from({ length: 11 }, (_, index) => migration(
        `migration_${index + 1}`,
        200 + index,
        index === 0 ? 'baseline' : index === 1 ? 'integrity' : 'expand',
        index === 0
          ? 'SELECT migration_one'
          : index === 1
            ? 'SELECT migration_two'
            : `SELECT migration_${index + 1}`,
        String.fromCharCode(97 + (index % 6)),
      )),
    );
    const session = new FakeMigrationSession();

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan: longPlan,
    })).resolves.toEqual({
      applied: longPlan.map(({ tag }) => tag),
      alreadyAppliedCount: 0,
    });
    expect(session.journal).toHaveLength(longPlan.length);
  });

  it('commits completed migrations, rolls back a failure, and resumes exactly once', async () => {
    const session = new FakeMigrationSession();
    session.failStatement = 'SELECT migration_two';

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    })).rejects.toMatchObject({
      code: 'migration-execution-failed',
    });
    expect(session.journal).toEqual([journalRow(1, plan[0]!)]);
    expect(session.operations.filter(({ text }) => text === 'COMMIT')).toHaveLength(1);
    expect(session.operations.filter(({ text }) => text === 'ROLLBACK')).toHaveLength(1);

    session.failStatement = undefined;
    const resumed = await runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    });
    expect(resumed).toEqual({
      applied: ['integrity'],
      alreadyAppliedCount: 1,
    });
    expect(session.journal).toHaveLength(2);

    const current = await runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    });
    expect(current).toEqual({
      applied: [],
      alreadyAppliedCount: 2,
    });
    expect(session.journal).toHaveLength(2);
  });

  it('reports what a stopped run committed and which migration did not commit', async () => {
    const session = new FakeMigrationSession();
    session.failStatement = 'SELECT migration_two';

    const failure = await runWorkshopMigrations(session, { expectedDatabaseName: 'workshop_preview', plan })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopMigrationRunError);
    expect(failure).toMatchObject({
      code: 'migration-execution-failed',
      message: 'migration-execution-failed: migration integrity did not commit',
      progress: { alreadyAppliedCount: 0, committed: [plan[0]!.tag], interrupted: { tag: 'integrity', commit: 'not_committed' } },
      lockReleaseFailure: null,
    });
    const report = formatWorkshopMigrationFailure('preview', failure);
    expect(report).toContain(`committed in this run: 1 (${plan[0]!.tag})`);
    expect(report).toContain('integrity: not committed');
    // Driver messages can quote values; only the error class reaches the report.
    expect(report).toContain('cause: Error');
    expect(report).not.toContain('synthetic database failure');
  });

  it('marks a commit without acknowledgement as unknown and keeps a later lock release failure', async () => {
    const session = new FakeMigrationSession();
    session.loseCommitAcknowledgement = true;
    session.releaseLock = false;

    const failure = await runWorkshopMigrations(session, { expectedDatabaseName: 'workshop_preview', plan })
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: 'migration-execution-failed',
      progress: { committed: [], interrupted: { tag: plan[0]!.tag, commit: 'unknown' } },
      lockReleaseFailure: { code: 'migration-lock-release-failed' },
    });
    const report = formatWorkshopMigrationFailure('preview', failure);
    expect(report).toContain('COMMIT was sent without an acknowledgement');
    expect(report).toContain('afterwards: migration-lock-release-failed');
    expect(report).toContain('cause: Error [ECONNRESET]');
    expect(report).not.toContain('Connection terminated');
  });

  it('reports committed migrations when only the lock release fails', async () => {
    const session = new FakeMigrationSession();
    session.releaseLock = false;

    await expect(runWorkshopMigrations(session, { expectedDatabaseName: 'workshop_preview', plan })).rejects.toMatchObject({
      code: 'migration-lock-release-failed',
      progress: { alreadyAppliedCount: 0, committed: plan.map(({ tag }) => tag), interrupted: null },
      lockReleaseFailure: null,
    });
    expect(session.journal).toHaveLength(plan.length);
  });

  it('keeps a failed run\'s progress when connection cleanup also fails', async () => {
    const session = new FakeMigrationSession();
    session.failStatement = 'SELECT migration_two';
    const failure = await runWorkshopMigrations(session, { expectedDatabaseName: 'workshop_preview', plan })
      .catch((error: unknown) => error);
    const cleanup = new AggregateError([failure, Object.assign(new Error('pool end failed'), { code: 'ECONNRESET' })], 'POSTGRES_POOL_SESSION_CLEANUP_FAILED');

    const report = formatWorkshopMigrationFailure('preview', cleanup);
    expect(report).toContain('Workshop migration failed: migration-execution-failed: migration integrity did not commit');
    expect(report).toContain(`committed in this run: 1 (${plan[0]!.tag})`);
    expect(report).toContain('integrity: not committed');
    expect(report).toContain('afterwards: connection cleanup failed: Error [ECONNRESET]');
    expect(report).not.toContain('pool end failed');
  });

  it('keeps a completed run when only connection cleanup fails', () => {
    const cleanup = new AggregateError([new Error('pool end failed')], 'POSTGRES_POOL_SESSION_CLEANUP_FAILED');
    const report = formatWorkshopMigrationFailure('production', cleanup, { applied: ['integrity'], alreadyAppliedCount: 1 });
    expect(report).toContain('Workshop migration failed: POSTGRES_POOL_SESSION_CLEANUP_FAILED');
    expect(report).toContain('committed in this run: 1 (integrity)');
    expect(report).toContain('production database journal is current');
    expect(report).not.toContain('pool end failed');
  });

  it('keeps an exact phased prefix and resumes only the failed suffix', async () => {
    const phasedPlan: WorkshopMigrationPlan = Object.freeze([
      ...plan,
      migration('expand', 400, 'expand', 'SELECT migration_expand', 'c'),
      migration('backfill', 500, 'backfill', 'SELECT migration_backfill', 'd'),
      migration('validate', 600, 'validate', 'SELECT migration_validate', 'e'),
      migration('contract', 700, 'contract', 'SELECT migration_contract', 'f'),
    ]);
    const session = new FakeMigrationSession();
    session.journalExists = true;
    session.hasWorkshopObjects = true;
    session.hasBaselineSentinel = true;
    session.hasIntegritySentinel = true;
    session.journal = [
      journalRow(1, phasedPlan[0]!),
      journalRow(2, phasedPlan[1]!),
    ];
    session.failStatement = 'SELECT migration_validate';

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan: phasedPlan,
    })).rejects.toMatchObject({
      code: 'migration-execution-failed',
    });
    expect(session.journal).toEqual([
      journalRow(1, phasedPlan[0]!),
      journalRow(2, phasedPlan[1]!),
      journalRow(3, phasedPlan[2]!),
      journalRow(4, phasedPlan[3]!),
    ]);

    session.failStatement = undefined;
    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan: phasedPlan,
    })).resolves.toEqual({
      applied: ['validate', 'contract'],
      alreadyAppliedCount: 4,
    });
    expect(session.journal).toEqual(phasedPlan.map((entry, index) =>
      journalRow(index + 1, entry)));
  });

  it.each([
    {
      name: 'retired 25-entry lineage',
      rows: Array.from({ length: 25 }, (_, index) => ({
        id: String(index + 1),
        hash: 'f'.repeat(64),
        createdAt: String(100 + index),
      })),
      code: 'legacy-lineage-rebuild-required',
    },
    {
      name: 'hash drift',
      rows: [{
        id: '1',
        hash: 'f'.repeat(64),
        createdAt: String(plan[0]!.folderMillis),
      }],
      code: 'hash-mismatch',
    },
    {
      name: 'unknown gap',
      rows: [journalRow(1, plan[1]!)],
      code: 'unknown-lineage',
    },
    {
      name: 'future journal',
      rows: [
        journalRow(1, plan[0]!),
        journalRow(2, plan[1]!),
        { id: '3', hash: 'f'.repeat(64), createdAt: '400' },
      ],
      code: 'future-lineage',
    },
  ])('rejects $name before persistent DDL', async ({ rows, code }) => {
    const session = new FakeMigrationSession();
    session.journalExists = true;
    session.hasWorkshopObjects = true;
    session.hasBaselineSentinel = true;
    session.hasIntegritySentinel = true;
    session.journal = rows;

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    })).rejects.toMatchObject({ code });
    expect(session.persistentDdlOperations()).toEqual([]);
    expect(session.operations.at(-1)?.text).toContain('pg_advisory_unlock');
  });

  it('rejects a journal whose committed schema sentinel is missing', async () => {
    const session = new FakeMigrationSession();
    session.journalExists = true;
    session.hasWorkshopObjects = true;
    session.journal = [journalRow(1, plan[0]!)];

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    })).rejects.toMatchObject({ code: 'unknown-lineage' });
    expect(session.persistentDdlOperations()).toEqual([]);
  });

  it.each([
    ['PostgreSQL major', { serverVersionNum: '180000' }],
    ['database identity', { currentDatabase: 'other_database' }],
    ['schema', { currentSchema: 'private' }],
    ['read-only target', { transactionReadOnly: 'on' }],
    ['recovery target', { inRecovery: true }],
    ['schema privilege', { hasPublicCreate: false }],
    ['database privilege', { hasDatabaseCreate: false }],
  ] as const)('rejects an incompatible %s before taking the lock', async (_name, override) => {
    const session = new FakeMigrationSession();
    session.target = { ...session.target, ...override };

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    })).rejects.toMatchObject({
      code: 'target-incompatible',
    });
    expect(session.operations.some(({ text }) => text.includes('pg_try_advisory_lock')))
      .toBe(false);
    expect(session.persistentDdlOperations()).toEqual([]);
  });

  it('fails immediately when another runner holds the session mutex', async () => {
    const session = new FakeMigrationSession();
    session.lockAvailable = false;

    await expect(runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan,
    })).rejects.toMatchObject({
      code: 'lock-unavailable',
    });
    expect(session.operations.some(({ text }) => text.includes('to_regclass'))).toBe(false);
    expect(session.persistentDdlOperations()).toEqual([]);
  });

  it('binds future phases to bounded server-side timeout budgets', async () => {
    const phasedPlan: WorkshopMigrationPlan = Object.freeze([
      ...plan,
      migration('expand', 400, 'expand', 'SELECT migration_expand', 'c'),
      migration('backfill', 500, 'backfill', 'SELECT migration_backfill', 'd'),
      migration('validate', 600, 'validate', 'SELECT migration_validate', 'e'),
      migration('contract', 700, 'contract', 'SELECT migration_contract', 'f'),
    ]);
    const session = new FakeMigrationSession();
    session.journalExists = true;
    session.hasWorkshopObjects = true;
    session.hasBaselineSentinel = true;
    session.hasIntegritySentinel = true;
    session.journal = [
      journalRow(1, phasedPlan[0]!),
      journalRow(2, phasedPlan[1]!),
    ];

    await runWorkshopMigrations(session, {
      expectedDatabaseName: 'workshop_preview',
      plan: phasedPlan,
    });

    expect(session.operations
      .filter(({ text }) => text.startsWith('SELECT set_config'))
      .map(({ values }) => values)).toEqual([
      ['5s', '60s', '30s', '3min'],
      ['5s', '2min', '30s', '5min'],
      ['5s', '5min', '30s', '10min'],
      ['5s', '60s', '30s', '3min'],
    ]);
  });
});
