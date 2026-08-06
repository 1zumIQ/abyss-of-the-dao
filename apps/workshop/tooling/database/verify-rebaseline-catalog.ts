import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { z } from 'zod';

import { parseCliOptions } from '@daoyuan/cli/parse';

import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogForPrelaunchParity,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
  workshopFunctionSearchPathConfiguration,
} from '../testing/database-catalog';
import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  assertEmbeddedPostgresVersion,
  normalizeEmbeddedPostgresVersion,
  readCatalogRuntimeProvenance,
  refreshCatalogRuntimeReference,
  type CatalogRuntimeReference,
} from '../testing/catalog-runtime-provenance';
import { workshopPrelaunchCatalogReference } from '../testing/database-catalog-reference';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '../../../..');
const candidateMigrationsFolder = resolve(scriptDirectory, '../../drizzle');
const execFileAsync = promisify(execFile);

const journalSchema = z.object({
  version: z.string(),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.string(),
    when: z.number().int().positive(),
    tag: z.string(),
    breakpoints: z.boolean(),
  })),
});
const functionConfigurationSchema = z.object({
  configuration: z.string().nullable(),
  security_definer: z.boolean(),
});
const serverVersionRowSchema = z.object({ server_version: z.string() });

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function waitForProcess(
  process: ReturnType<typeof spawn>,
  label: string,
): Promise<void> {
  return new Promise((resolveProcess, rejectProcess) => {
    process.once('error', rejectProcess);
    process.once('exit', (code, signal) => {
      if (code === 0) {
        resolveProcess();
        return;
      }
      rejectProcess(new Error(
        `${label} failed with ${signal === null ? `exit ${code}` : signal}`,
      ));
    });
  });
}

async function extractReferenceLineage(destination: string): Promise<void> {
  const archive = spawn('git', [
    'archive',
    '--format=tar',
    workshopPrelaunchCatalogReference.source.commit,
    'apps/workshop/drizzle',
  ], {
    cwd: repositoryRoot,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const extract = spawn('tar', ['-xf', '-', '-C', destination], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (!archive.stdout || !extract.stdin) {
    throw new Error('Unable to connect the Git archive to the temporary extractor');
  }
  archive.stdout.pipe(extract.stdin);
  await Promise.all([
    waitForProcess(archive, 'git archive'),
    waitForProcess(extract, 'tar extraction'),
  ]);
}

async function createCatalog(
  migrationsFolder: string,
  expectedEmbeddedPostgres: string,
  verifyEmbedded: boolean,
): Promise<Readonly<{
  catalog: Awaited<ReturnType<typeof readWorkshopCatalog>>;
  embeddedPostgresVersion: string;
}>> {
  const database = new PGlite();
  try {
    await migrate(drizzle(database), {
      migrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__workshop_migrations',
    });
    const rows = await database.query('SHOW server_version');
    const embeddedPostgresVersion = serverVersionRowSchema.parse(
      rows.rows[0],
    ).server_version;
    if (verifyEmbedded) {
      assertEmbeddedPostgresVersion(
        embeddedPostgresVersion,
        expectedEmbeddedPostgres,
      );
    }
    return {
      catalog: await readWorkshopCatalog(database),
      embeddedPostgresVersion,
    };
  } finally {
    await database.close();
  }
}

async function createInitialCandidateLineage(destination: string): Promise<void> {
  const candidateJournal = journalSchema.parse(JSON.parse(
    await readFile(
      resolve(candidateMigrationsFolder, 'meta/_journal.json'),
      'utf8',
    ),
  ) as unknown);
  const initialEntries = candidateJournal.entries.slice(0, 2);
  if (
    initialEntries[0]?.tag.endsWith('_workshop_database_baseline') !== true
    || initialEntries[1]?.tag.endsWith('_workshop_database_integrity') !== true
  ) {
    throw new Error('Candidate initial rebaseline pair is missing or reordered');
  }

  await mkdir(resolve(destination, 'meta'), { recursive: true });
  await Promise.all(initialEntries.map(({ tag }) =>
    copyFile(
      resolve(candidateMigrationsFolder, `${tag}.sql`),
      resolve(destination, `${tag}.sql`),
    )));
  await writeFile(
    resolve(destination, 'meta/_journal.json'),
    `${JSON.stringify({
      ...candidateJournal,
      entries: initialEntries,
    }, null, 2)}\n`,
  );
}

async function main(): Promise<void> {
  const options = parseCliOptions({
    name: 'db:verify-rebaseline',
    args: process.argv.slice(2),
    options: ['--refresh'],
    unknownError: 'Usage: pnpm db:verify-rebaseline [--refresh]',
  });
  const refresh = options.refresh === true;
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-catalog-reference-'),
  );
  try {
    const reference = workshopPrelaunchCatalogReference;
    const referenceFilePath = resolve(
      scriptDirectory,
      '../testing/database-catalog-reference.ts',
    );
    const treeResult = await execFileAsync(
      'git',
      ['rev-parse', `${reference.source.commit}:apps/workshop/drizzle`],
      { cwd: repositoryRoot },
    );
    if (treeResult.stdout.trim() !== reference.source.migrationsTreeOid) {
      throw new Error('Pinned reference migration tree does not match its fixture');
    }

    await assertCatalogReaderProvenance(
      resolve(repositoryRoot, reference.generator.sourcePath),
      reference.generator.sourceSha256,
    );
    const runtimeProvenance = await readCatalogRuntimeProvenance();
    if (!refresh) {
      assertCatalogRuntimeProvenance(runtimeProvenance, reference.runtime);
    }

    await extractReferenceLineage(temporaryDirectory);
    const referenceMigrationsFolder = resolve(
      temporaryDirectory,
      'apps/workshop/drizzle',
    );
    const candidateInitialMigrationsFolder = resolve(
      temporaryDirectory,
      'candidate-initial-rebaseline',
    );
    await createInitialCandidateLineage(candidateInitialMigrationsFolder);
    const referenceSqlFiles = (await readdir(referenceMigrationsFolder))
      .filter((name) => name.endsWith('.sql'));
    if (referenceSqlFiles.length !== reference.source.sqlFileCount) {
      throw new Error('Pinned reference SQL count does not match its fixture');
    }

    const journalBytes = await readFile(resolve(
      temporaryDirectory,
      reference.source.journal.path,
    ));
    if (sha256(journalBytes) !== reference.source.journal.sha256) {
      throw new Error('Pinned reference journal hash does not match its fixture');
    }
    const journal = journalSchema.parse(
      JSON.parse(journalBytes.toString('utf8')) as unknown,
    );
    if (journal.entries.length !== reference.source.journal.entryCount) {
      throw new Error('Pinned reference journal count does not match its fixture');
    }

    const waterlineBytes = await readFile(resolve(
      temporaryDirectory,
      reference.source.waterline.path,
    ));
    const waterlineSha256 = sha256(waterlineBytes);
    if (waterlineSha256 !== reference.source.waterline.sha256) {
      throw new Error('Pinned reference migration hash does not match its fixture');
    }

    const [rawReferenceCatalog, rawCandidateCatalog] = await Promise.all([
      createCatalog(
        referenceMigrationsFolder,
        reference.runtime.embeddedPostgres,
        !refresh,
      ),
      createCatalog(
        candidateInitialMigrationsFolder,
        reference.runtime.embeddedPostgres,
        !refresh,
      ),
    ]);
    const embeddedPostgresVersion =
      rawReferenceCatalog.embeddedPostgresVersion;
    const unhardenedFunctions = rawCandidateCatalog.catalog.functions.filter(
      (canonicalRow) => {
        const functionConfiguration = functionConfigurationSchema.parse(
          JSON.parse(canonicalRow) as unknown,
        );
        return functionConfiguration.configuration
            !== workshopFunctionSearchPathConfiguration
          || functionConfiguration.security_definer;
      },
    );
    if (unhardenedFunctions.length > 0) {
      throw new Error(
        `${unhardenedFunctions.length} candidate functions violate invoker/search_path policy`,
      );
    }
    const referenceCatalog = normalizeWorkshopCatalogForPrelaunchParity(
      rawReferenceCatalog.catalog,
    );
    const candidateCatalog = normalizeWorkshopCatalogForPrelaunchParity(
      rawCandidateCatalog.catalog,
    );
    const referenceSummary = summarizeWorkshopCatalog(referenceCatalog);
    const candidateSummary = summarizeWorkshopCatalog(candidateCatalog);
    if (
      JSON.stringify(referenceSummary)
      !== JSON.stringify(reference.summary)
    ) {
      throw new Error('Pinned reference catalog does not match its fixture');
    }
    const referenceManifest = createWorkshopCatalogManifest(referenceCatalog);
    const candidateManifest = createWorkshopCatalogManifest(candidateCatalog);
    const differences = compareWorkshopCatalogManifests(
      referenceManifest,
      candidateManifest,
    );
    if (differences.length > 0) {
      throw new Error(
        `Candidate catalog has ${differences.length} object differences:\n${
          JSON.stringify(differences.slice(0, 20), null, 2)
        }`,
      );
    }

    let runtimeEvidence: CatalogRuntimeReference = reference.runtime;
    if (refresh) {
      runtimeEvidence = {
        ...runtimeProvenance,
        embeddedPostgres: normalizeEmbeddedPostgresVersion(
          embeddedPostgresVersion,
        ),
      };
      await refreshCatalogRuntimeReference(
        referenceFilePath,
        reference,
        runtimeEvidence,
      );
    }

    process.stdout.write(`${JSON.stringify({
      source: reference.source,
      generator: reference.generator,
      runtime: runtimeEvidence,
      waterlineSha256,
      referenceSummary,
      candidateSummary,
      catalogDifferenceCount: differences.length,
      hardenedFunctionCount: rawCandidateCatalog.catalog.functions.length,
      equivalent: true,
    }, null, 2)}\n`);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Workshop catalog verification failed: ${message}\n`);
  process.exitCode = 1;
});
