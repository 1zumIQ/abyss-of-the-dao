import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  readWorkshopMigrationPlan,
  reconcileWorkshopMigrationJournal,
  WorkshopMigrationError,
  type WorkshopMigration,
  type WorkshopMigrationPlan,
} from './migration-contract';

const temporaryDirectories: string[] = [];
const baselineTags = [
  '20260727090059_workshop_database_baseline',
  '20260727090100_workshop_database_integrity',
] as const;
const baselineTimestamps = [1_785_142_859_087, 1_785_142_860_000] as const;

type TestJournalEntry = Readonly<{
  sql?: string;
  tag: string;
  when: number;
}>;

function temporaryMigrationDirectory(entries: readonly TestJournalEntry[]): string {
  const directory = mkdtempSync(join(tmpdir(), 'workshop-migration-contract-'));
  temporaryDirectories.push(directory);
  mkdirSync(join(directory, 'meta'));
  writeFileSync(join(directory, 'meta/_journal.json'), JSON.stringify({
    version: '7',
    dialect: 'postgresql',
    entries: entries.map((entry, index) => ({
      idx: index,
      version: '7',
      when: entry.when,
      tag: entry.tag,
      breakpoints: true,
    })),
  }));
  for (const entry of entries) {
    writeFileSync(
      join(directory, `${entry.tag}.sql`),
      entry.sql
        ?? `SELECT '${entry.tag}';\n--> statement-breakpoint\nSELECT ${entry.when};\n`,
    );
  }
  return directory;
}

function initialEntries(): TestJournalEntry[] {
  return baselineTags.map((tag, index) => ({
    tag,
    when: baselineTimestamps[index]!,
  }));
}

function migration(
  tag: string,
  folderMillis: number,
  hashCharacter: string,
): WorkshopMigration {
  return Object.freeze({
    tag,
    folderMillis,
    hash: hashCharacter.repeat(64),
    statements: Object.freeze(['SELECT 1']),
    phase: 'expand',
  });
}

function row(
  id: number,
  migrationEntry: WorkshopMigration,
  overrides: Partial<{ hash: string; createdAt: string }> = {},
) {
  return {
    id: String(id),
    hash: overrides.hash ?? migrationEntry.hash,
    createdAt: overrides.createdAt ?? String(migrationEntry.folderMillis),
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Workshop migration plan contract', () => {
  it('accepts the committed baseline pair followed by phased migrations', () => {
    const plan = readWorkshopMigrationPlan();

    expect(plan.slice(0, 2).map(({ tag, phase }) => ({ tag, phase }))).toEqual([
      { tag: baselineTags[0], phase: 'baseline' },
      { tag: baselineTags[1], phase: 'integrity' },
    ]);
    expect(plan.slice(2, 10).map(({ tag, phase }) => ({ tag, phase }))).toEqual([
      {
        tag: '20260727112704_expand_review_queue_projection',
        phase: 'expand',
      },
      {
        tag: '20260727112705_backfill_review_queue_projection',
        phase: 'backfill',
      },
      {
        tag: '20260727112706_validate_review_queue_projection',
        phase: 'validate',
      },
      {
        tag: '20260727112707_contract_review_queue_projection',
        phase: 'contract',
      },
      {
        tag: '20260727114633_expand_validation_execution_limits',
        phase: 'expand',
      },
      {
        tag: '20260727114634_backfill_validation_execution_limits',
        phase: 'backfill',
      },
      {
        tag: '20260727114635_validate_validation_execution_limits',
        phase: 'validate',
      },
      {
        tag: '20260727114636_contract_validation_execution_limits',
        phase: 'contract',
      },
    ]);
    expect(plan.slice(10, 15).map(({ tag, phase }) => ({ tag, phase }))).toEqual([
      {
        tag: '20260727123021_expand_image_normalization_permits',
        phase: 'expand',
      },
      {
        tag: '20260727123244_expand_authoring_draft_slices',
        phase: 'expand',
      },
      {
        tag: '20260727123245_backfill_authoring_draft_slices',
        phase: 'backfill',
      },
      {
        tag: '20260727123246_validate_authoring_draft_slices',
        phase: 'validate',
      },
      {
        tag: '20260727123247_contract_authoring_draft_slices',
        phase: 'contract',
      },
    ]);
    expect(plan.slice(2).every(({ phase }) =>
      phase !== 'baseline' && phase !== 'integrity')).toBe(true);
    expect(plan.every((entry) => /^[0-9a-f]{64}$/u.test(entry.hash))).toBe(true);
    expect(plan.every((entry) => entry.statements.length > 0)).toBe(true);
  });

  it('accepts each explicit future migration phase', () => {
    const entries = [
      ...initialEntries(),
      {
        tag: '20260728090000_expand_package_summary',
        when: 1_785_229_200_000,
      },
      {
        tag: '20260728090100_backfill_package_summary',
        when: 1_785_229_260_000,
      },
      {
        tag: '20260728090200_validate_package_summary',
        when: 1_785_229_320_000,
      },
      {
        tag: '20260728090300_contract_package_summary',
        when: 1_785_229_380_000,
      },
    ];

    const plan = readWorkshopMigrationPlan(temporaryMigrationDirectory(entries));

    expect(plan.map((entry) => entry.phase)).toEqual([
      'baseline',
      'integrity',
      'expand',
      'backfill',
      'validate',
      'contract',
    ]);
  });

  it('rejects an unphased future migration', () => {
    const directory = temporaryMigrationDirectory([
      ...initialEntries(),
      {
        tag: '20260728090000_add_package_summary',
        when: 1_785_229_200_000,
      },
    ]);

    expect(() => readWorkshopMigrationPlan(directory))
      .toThrowError(/local-contract-invalid.*must declare/u);
  });

  it.each([
    {
      phase: 'expand',
      sql: 'UPDATE workshop_packages SET slug = slug;\n',
      expectedOwner: 'backfill',
    },
    {
      phase: 'backfill',
      sql: 'ALTER TABLE workshop_packages VALIDATE CONSTRAINT package_shape;\n',
      expectedOwner: 'validate',
    },
    {
      phase: 'validate',
      sql: 'ALTER TABLE workshop_packages ALTER COLUMN slug SET NOT NULL;\n',
      expectedOwner: 'contract',
    },
    {
      phase: 'expand',
      sql: 'DROP TRIGGER package_guard ON workshop_packages;\n',
      expectedOwner: 'contract',
    },
  ] as const)(
    'rejects $phase statements owned by $expectedOwner',
    ({ phase, sql, expectedOwner }) => {
      const directory = temporaryMigrationDirectory([
        ...initialEntries(),
        {
          tag: `20260728090000_${phase}_phase_ownership`,
          when: 1_785_229_200_000,
          sql,
        },
      ]);

      expect(() => readWorkshopMigrationPlan(directory))
        .toThrowError(new RegExp(`owned by ${expectedOwner}, not ${phase}`, 'u'));
    },
  );

  it('rejects non-monotonic journals and orphan SQL files', () => {
    const nonMonotonic = temporaryMigrationDirectory([
      initialEntries()[0]!,
      {
        tag: baselineTags[1],
        when: baselineTimestamps[0],
      },
    ]);
    expect(() => readWorkshopMigrationPlan(nonMonotonic))
      .toThrowError(/timestamps must be strictly increasing/u);

    const orphan = temporaryMigrationDirectory(initialEntries());
    writeFileSync(join(orphan, '20260728090000_expand_orphan.sql'), 'SELECT 1;\n');
    expect(() => readWorkshopMigrationPlan(orphan))
      .toThrowError(/SQL files and journal entries differ/u);
  });

  it('rejects invalid UTF-8 before asking Drizzle to decode SQL', () => {
    const directory = temporaryMigrationDirectory(initialEntries());
    writeFileSync(join(directory, `${baselineTags[1]}.sql`), Buffer.from([0xc3, 0x28]));

    expect(() => readWorkshopMigrationPlan(directory))
      .toThrowError(/not valid UTF-8/u);
  });
});

describe('Workshop database migration journal reconciliation', () => {
  const plan: WorkshopMigrationPlan = Object.freeze([
    migration('baseline', 200, 'a'),
    migration('integrity', 300, 'b'),
  ]);

  it('accepts only an exact repository prefix', () => {
    expect(reconcileWorkshopMigrationJournal(plan, [], false)).toEqual({
      appliedCount: 0,
      pending: plan,
    });
    expect(reconcileWorkshopMigrationJournal(plan, [row(4, plan[0]!)], true)).toEqual({
      appliedCount: 1,
      pending: [plan[1]],
    });
    expect(reconcileWorkshopMigrationJournal(
      plan,
      [row(4, plan[0]!), row(8, plan[1]!)],
      true,
    )).toEqual({
      appliedCount: 2,
      pending: [],
    });
  });

  it('rejects unjournaled Workshop objects and the retired older lineage', () => {
    expect(() => reconcileWorkshopMigrationJournal(plan, [], true))
      .toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
        code: 'dirty-fresh-target',
      }));
    expect(() => reconcileWorkshopMigrationJournal(
      plan,
      [row(1, plan[0]!, { createdAt: '100' })],
      true,
    )).toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
      code: 'legacy-lineage-rebuild-required',
    }));
  });

  it('rejects hash drift, unknown gaps, future rows, and reordered rows', () => {
    expect(() => reconcileWorkshopMigrationJournal(
      plan,
      [row(1, plan[0]!, { hash: 'f'.repeat(64) })],
      true,
    )).toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
      code: 'hash-mismatch',
    }));
    expect(() => reconcileWorkshopMigrationJournal(
      plan,
      [row(1, plan[1]!)],
      true,
    )).toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
      code: 'unknown-lineage',
    }));
    expect(() => reconcileWorkshopMigrationJournal(
      plan,
      [
        row(1, plan[0]!),
        row(2, plan[1]!),
        { id: '3', hash: 'c'.repeat(64), createdAt: '400' },
      ],
      true,
    )).toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
      code: 'future-lineage',
    }));
    expect(() => reconcileWorkshopMigrationJournal(
      plan,
      [row(2, plan[0]!), row(1, plan[1]!)],
      true,
    )).toThrowError(expect.objectContaining<Partial<WorkshopMigrationError>>({
      code: 'unknown-lineage',
    }));
  });
});
