import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import { z } from 'zod';

import type {
  WorkshopConsolidationReference,
} from '../testing/database-consolidation-reference';
import type {
  FullRecordedMigrationJournalRow,
} from './migration-plumbing';

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../..',
);
const execFileAsync = promisify(execFile);
const journalSchema = z.object({
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    when: z.number().int().positive().safe(),
    tag: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/u),
    breakpoints: z.boolean(),
  }).passthrough()),
}).passthrough();

export type PinnedWorkshopConsolidationMigration =
  FullRecordedMigrationJournalRow & Readonly<{
    tag: string;
  }>;

export type PinnedWorkshopConsolidationSource = Readonly<{
  migrationsFolder: string;
  migrations: readonly PinnedWorkshopConsolidationMigration[];
}>;

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function pathWithin(root: string, path: string): string {
  const exactPath = resolve(root, path);
  const relation = relative(root, exactPath);
  if (relation === '' || relation.startsWith('..') || resolve(root, relation) !== exactPath) {
    throw new Error('Pinned consolidation source path is invalid');
  }
  return exactPath;
}

/**
 * Materializes the reviewed pre-rebaseline migration tree from its pinned Git
 * commit and returns the exact rows Drizzle would have recorded. The caller
 * owns and removes the supplied temporary directory.
 */
export async function materializePinnedWorkshopConsolidationSource(
  temporaryDirectory: string,
  reference: WorkshopConsolidationReference,
): Promise<PinnedWorkshopConsolidationSource> {
  const tree = await execFileAsync(
    'git',
    ['rev-parse', `${reference.source.commit}:apps/workshop/drizzle`],
    { cwd: repositoryRoot },
  );
  if (tree.stdout.trim() !== reference.source.migrationsTreeOid) {
    throw new Error('Pinned consolidation source tree differs from its reference');
  }

  const archivePath = resolve(temporaryDirectory, 'source-lineage.tar');
  await execFileAsync('git', [
    'archive',
    '--format=tar',
    `--output=${archivePath}`,
    reference.source.commit,
    'apps/workshop/drizzle',
  ], { cwd: repositoryRoot });
  await execFileAsync('tar', ['-xf', archivePath, '-C', temporaryDirectory]);

  const migrationsFolder = resolve(
    temporaryDirectory,
    'apps/workshop/drizzle',
  );
  const sqlFileCount = (await readdir(migrationsFolder)).filter(
    (name) => name.endsWith('.sql'),
  ).length;
  if (sqlFileCount !== reference.source.sqlFileCount) {
    throw new Error(
      `Pinned consolidation source has ${sqlFileCount} SQL files; expected ${
        reference.source.sqlFileCount
      }`,
    );
  }

  const journalBytes = await readFile(pathWithin(
    temporaryDirectory,
    reference.source.journal.path,
  ));
  if (sha256(journalBytes) !== reference.source.journal.sha256) {
    throw new Error('Pinned consolidation source journal hash differs');
  }
  const journal = journalSchema.parse(
    JSON.parse(journalBytes.toString('utf8')) as unknown,
  );
  if (journal.entries.length !== reference.source.journal.entryCount) {
    throw new Error('Pinned consolidation source journal count differs');
  }

  const drizzleMigrations = readMigrationFiles({ migrationsFolder });
  if (drizzleMigrations.length !== journal.entries.length) {
    throw new Error('Pinned consolidation source Drizzle plan count differs');
  }
  const migrations = journal.entries.map((entry, index) => {
    const migration = drizzleMigrations[index];
    if (
      entry.idx !== index
      || migration === undefined
      || migration.folderMillis !== entry.when
      || migration.bps !== entry.breakpoints
      || !/^[0-9a-f]{64}$/u.test(migration.hash)
    ) {
      throw new Error(`Pinned source journal differs at ${entry.tag}`);
    }
    return Object.freeze({
      id: String(index + 1),
      tag: entry.tag,
      hash: migration.hash,
      createdAt: String(migration.folderMillis),
    });
  });

  const waterlineBytes = await readFile(pathWithin(
    temporaryDirectory,
    reference.source.waterline.path,
  ));
  if (sha256(waterlineBytes) !== reference.source.waterline.sha256) {
    throw new Error('Pinned consolidation source waterline hash differs');
  }
  if (migrations.at(-1)?.hash !== reference.source.waterline.sha256) {
    throw new Error('Pinned consolidation source waterline journal hash differs');
  }
  return Object.freeze({
    migrationsFolder,
    migrations: Object.freeze(migrations),
  });
}
