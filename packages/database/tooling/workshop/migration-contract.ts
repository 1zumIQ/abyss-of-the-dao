import { readFileSync, readdirSync, type Dirent } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import * as z from 'zod';

const toolingDirectory = dirname(fileURLToPath(import.meta.url));

export const workshopMigrationsFolder = resolve(toolingDirectory, '../../migrations/workshop');

const initialMigrationTags = [
  '20260813170247_workshop_database_baseline',
  '20260813170249_workshop_database_integrity',
] as const;

export type WorkshopMigrationPhase =
  | 'baseline'
  | 'integrity'
  | 'expand'
  | 'backfill'
  | 'validate'
  | 'contract'
  | 'rebaseline';

export type WorkshopMigration = Readonly<{
  tag: string;
  folderMillis: number;
  hash: string;
  statements: readonly string[];
  phase: WorkshopMigrationPhase;
}>;

export type WorkshopMigrationPlan = readonly WorkshopMigration[];

type WorkshopDatabaseJournalRow = Readonly<z.infer<typeof databaseJournalRowSchema>>;

export type WorkshopMigrationReconciliation = Readonly<{
  appliedCount: number;
  pending: WorkshopMigrationPlan;
}>;

export type WorkshopMigrationFailureCode =
  | 'dirty-fresh-target'
  | 'future-lineage'
  | 'hash-mismatch'
  | 'legacy-lineage-rebuild-required'
  | 'local-contract-invalid'
  | 'lock-unavailable'
  | 'migration-execution-failed'
  | 'migration-lock-release-failed'
  | 'migration-postcondition-failed'
  | 'target-incompatible'
  | 'unknown-lineage';

export class WorkshopMigrationError extends Error {
  readonly code: WorkshopMigrationFailureCode;

  constructor(code: WorkshopMigrationFailureCode, detail?: string, options?: ErrorOptions) {
    super(detail === undefined ? code : `${code}: ${detail}`, options);
    this.name = 'WorkshopMigrationError';
    this.code = code;
  }
}

export const workshopMigrationJournalSchema = z.object({
  version: z.literal('7'),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.literal('7'),
    when: z.number().int().positive().safe(),
    tag: z.string(),
    breakpoints: z.literal(true),
  }).strict()).min(initialMigrationTags.length),
}).strict();

/** Where drizzle's migrators and ours record applied migrations. */
export const workshopMigrationJournalTable = {
  migrationsSchema: 'drizzle',
  migrationsTable: '__workshop_migrations',
} as const;

/** One row of `workshopMigrationJournalSql`. */
export const databaseJournalRowSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/u),
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();

const futureMigrationTagPattern =
  /^[0-9]{14}_(expand|backfill|validate|contract|rebaseline)_[a-z0-9][a-z0-9_]*$/u;
const safeMigrationTagPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u;
const sqlFilePattern = /\.sql$/u;
type FutureMigrationPhase = Exclude<
  WorkshopMigrationPhase,
  'baseline' | 'integrity'
>;

const phaseOwnedStatements: readonly Readonly<{
  description: string;
  owner: FutureMigrationPhase;
  pattern: RegExp;
}>[] = Object.freeze([
  {
    description: 'data mutation',
    owner: 'backfill',
    pattern: /^(?:DELETE\s+FROM|INSERT\s+INTO|UPDATE)\b/iu,
  },
  {
    description: 'trigger disable or restore',
    owner: 'backfill',
    pattern: /^ALTER\s+TABLE[\s\S]*\b(?:DISABLE|ENABLE)\s+TRIGGER\b/iu,
  },
  {
    description: 'constraint validation',
    owner: 'validate',
    pattern: /^ALTER\s+TABLE[\s\S]*\bVALIDATE\s+CONSTRAINT\b/iu,
  },
  {
    description: 'NOT NULL enforcement',
    owner: 'contract',
    pattern: /^ALTER\s+TABLE[\s\S]*\bSET\s+NOT\s+NULL\b/iu,
  },
  {
    description: 'destructive schema contraction',
    owner: 'contract',
    pattern: /^(?:DROP\s+(?:INDEX|TABLE|TRIGGER)|ALTER\s+TABLE[\s\S]*\bDROP\s+(?:COLUMN|CONSTRAINT))\b/iu,
  },
  {
    description: 'constraint replacement',
    owner: 'contract',
    pattern: /^ALTER\s+TABLE[\s\S]*\bRENAME\s+CONSTRAINT\b/iu,
  },
]);

function failLocalContract(detail: string): never {
  throw new WorkshopMigrationError('local-contract-invalid', detail);
}

function parseJournal(migrationsFolder: string) {
  let document: unknown;
  try {
    document = JSON.parse(
      readFileSync(resolve(migrationsFolder, 'meta/_journal.json'), 'utf8'),
    ) as unknown;
  } catch {
    return failLocalContract('migration journal is missing or invalid');
  }
  const parsed = workshopMigrationJournalSchema.safeParse(document);
  if (!parsed.success) {
    return failLocalContract('migration journal does not match the supported format');
  }
  return parsed.data;
}

function migrationPhase(tag: string, index: number): WorkshopMigrationPhase {
  if (index < initialMigrationTags.length) {
    if (tag !== initialMigrationTags[index]) {
      return failLocalContract('the initial baseline pair is incomplete or reordered');
    }
    return index === 0 ? 'baseline' : 'integrity';
  }
  const match = futureMigrationTagPattern.exec(tag);
  if (match === null) {
    return failLocalContract(
      `migration ${tag} must declare expand, backfill, validate, contract, or rebaseline`,
    );
  }
  return match[1] as Exclude<WorkshopMigrationPhase, 'baseline' | 'integrity'>;
}

function verifyPhaseStatementOwnership(
  tag: string,
  phase: WorkshopMigrationPhase,
  statements: readonly string[],
): void {
  if (phase === 'baseline' || phase === 'integrity' || phase === 'rebaseline') return;
  for (const statement of statements) {
    const normalized = statement.trimStart();
    const ownership = phaseOwnedStatements.find(({ pattern }) =>
      pattern.test(normalized));
    if (ownership !== undefined && ownership.owner !== phase) {
      return failLocalContract(
        `migration ${tag} contains ${ownership.description} owned by `
        + `${ownership.owner}, not ${phase}`,
      );
    }
  }
}

function verifyMigrationFiles(
  migrationsFolder: string,
  expectedNames: readonly string[],
): void {
  let directoryEntries: Dirent<string>[];
  try {
    directoryEntries = readdirSync(migrationsFolder, { withFileTypes: true });
  } catch {
    return failLocalContract('migration directory is missing or unreadable');
  }
  const sqlEntries = directoryEntries.filter((entry) => sqlFilePattern.test(entry.name));
  if (sqlEntries.some((entry) => !entry.isFile())) {
    return failLocalContract('migration SQL files must be regular files');
  }
  const actualNames = sqlEntries.map((entry) => entry.name).sort();
  if (
    actualNames.length !== expectedNames.length
    || actualNames.some((name, index) => name !== expectedNames[index])
  ) {
    return failLocalContract('migration SQL files and journal entries differ');
  }
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const name of actualNames) {
    try {
      decoder.decode(readFileSync(resolve(migrationsFolder, name)));
    } catch {
      return failLocalContract(`migration ${name} is not valid UTF-8`);
    }
  }
}

export function readWorkshopMigrationPlan(
  migrationsFolder: string = workshopMigrationsFolder,
): WorkshopMigrationPlan {
  const journal = parseJournal(migrationsFolder);
  let previousTimestamp = -1;
  const tags = new Set<string>();
  const expectedNames: string[] = [];
  const phases: WorkshopMigrationPhase[] = [];

  for (const [index, entry] of journal.entries.entries()) {
    if (entry.idx !== index) {
      return failLocalContract('migration journal indexes must be contiguous');
    }
    if (entry.when <= previousTimestamp) {
      return failLocalContract('migration timestamps must be strictly increasing');
    }
    if (!safeMigrationTagPattern.test(entry.tag) || tags.has(entry.tag)) {
      return failLocalContract('migration tags must be unique safe basenames');
    }
    previousTimestamp = entry.when;
    tags.add(entry.tag);
    expectedNames.push(`${entry.tag}.sql`);
    phases.push(migrationPhase(entry.tag, index));
  }
  expectedNames.sort();
  verifyMigrationFiles(migrationsFolder, expectedNames);

  let drizzleMigrations: ReturnType<typeof readMigrationFiles>;
  try {
    drizzleMigrations = readMigrationFiles({ migrationsFolder });
  } catch {
    return failLocalContract('Drizzle could not read the committed migration plan');
  }
  if (drizzleMigrations.length !== journal.entries.length) {
    return failLocalContract('Drizzle migration count differs from the journal');
  }

  return Object.freeze(drizzleMigrations.map((migration, index) => {
    const entry = journal.entries[index];
    if (
      entry === undefined
      || migration.folderMillis !== entry.when
      || migration.bps !== entry.breakpoints
      || !/^[0-9a-f]{64}$/u.test(migration.hash)
    ) {
      return failLocalContract('Drizzle migration metadata differs from the journal');
    }
    const statements = Object.freeze(
      migration.sql.filter((statement) => statement.trim().length > 0),
    );
    const phase = phases[index]!;
    verifyPhaseStatementOwnership(entry.tag, phase, statements);
    return Object.freeze({
      tag: entry.tag,
      folderMillis: migration.folderMillis,
      hash: migration.hash,
      statements,
      phase,
    });
  }));
}

function parseDatabaseRows(rows: readonly unknown[]): WorkshopDatabaseJournalRow[] {
  const parsedRows: WorkshopDatabaseJournalRow[] = [];
  for (const row of rows) {
    const parsed = databaseJournalRowSchema.safeParse(row);
    if (!parsed.success) {
      throw new WorkshopMigrationError(
        'unknown-lineage',
        'database migration journal contains an invalid row',
      );
    }
    parsedRows.push(parsed.data);
  }
  return parsedRows;
}

export function reconcileWorkshopMigrationJournal(
  plan: WorkshopMigrationPlan,
  databaseRows: readonly unknown[],
  hasWorkshopObjects: boolean,
): WorkshopMigrationReconciliation {
  const rows = parseDatabaseRows(databaseRows);
  if (rows.length === 0 && hasWorkshopObjects) {
    throw new WorkshopMigrationError(
      'dirty-fresh-target',
      'Workshop objects exist without a known migration journal',
    );
  }
  if (
    rows[0] !== undefined
    && BigInt(rows[0].createdAt) < BigInt(plan[0]!.folderMillis)
  ) {
    throw new WorkshopMigrationError(
      'legacy-lineage-rebuild-required',
      'database still uses the retired pre-rebaseline migration history',
    );
  }
  if (rows.length > plan.length) {
    throw new WorkshopMigrationError(
      'future-lineage',
      'database migration journal is ahead of this repository',
    );
  }

  let previousId = 0n;
  let previousTimestamp = 0n;
  for (const [index, row] of rows.entries()) {
    const id = BigInt(row.id);
    const timestamp = BigInt(row.createdAt);
    if (id <= previousId || timestamp <= previousTimestamp) {
      throw new WorkshopMigrationError(
        'unknown-lineage',
        'database migration journal is duplicated or out of order',
      );
    }
    previousId = id;
    previousTimestamp = timestamp;

    const expected = plan[index];
    if (expected === undefined) {
      throw new WorkshopMigrationError(
        'future-lineage',
        'database migration journal is ahead of this repository',
      );
    }
    const expectedTimestamp = BigInt(expected.folderMillis);
    if (timestamp === expectedTimestamp && row.hash !== expected.hash) {
      throw new WorkshopMigrationError(
        'hash-mismatch',
        `database hash differs for migration ${expected.tag}`,
      );
    }
    if (timestamp !== expectedTimestamp || row.hash !== expected.hash) {
      if (timestamp > BigInt(plan.at(-1)!.folderMillis)) {
        throw new WorkshopMigrationError(
          'future-lineage',
          'database migration journal is ahead of this repository',
        );
      }
      throw new WorkshopMigrationError(
        'unknown-lineage',
        'database migration journal is not an exact repository prefix',
      );
    }
  }

  return Object.freeze({
    appliedCount: rows.length,
    pending: Object.freeze(plan.slice(rows.length)),
  });
}
