import {
  mkdtemp,
  readFile,
  rm,
} from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
} from './current-lineage-verifier';
import {
  workshopDatabaseCatalogManifestSha256,
  workshopDatabaseRuntimeCatalogManifestSha256,
} from './deployment-compatibility';
import {
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogRuntimeOwnership,
} from '../testing/database-catalog';
import {
  readWorkshopConsolidationReference,
} from '../testing/database-consolidation-reference';
import { readWorkshopMigrationPlan } from './migration-contract';

const temporaryDirectories: string[] = [];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (directory) => rm(directory, { recursive: true, force: true }),
  ));
});

describe('Workshop current migration lineage verifier', () => {
  it('reproduces the immutable baseline journal and catalog after forward migrations', async () => {
    const reference = await readWorkshopConsolidationReference();
    const directory = await mkdtemp(
      join(tmpdir(), 'workshop-baseline-prefix-test-'),
    );
    temporaryDirectories.push(directory);

    const lineage = await freezeWorkshopMigrationLineage(
      directory,
      reference.target.migrations.length,
    );
    const { evidence } = await verifyPGliteCurrentLineage(lineage);

    expect(readWorkshopMigrationPlan().length).toBeGreaterThan(lineage.plan.length);
    expect(lineage.plan.map(({ tag, hash }) => ({ tag, sha256: hash })))
      .toEqual(reference.target.migrations);
    expect(lineage.journalSha256).toBe(reference.target.journalSha256);
    expect(evidence.catalogManifestSha256)
      .toBe(reference.target.catalogManifestSha256);
    expect(evidence.catalogSummary).toEqual(reference.target.catalogSummary);
  });

  it('fresh-applies the complete dynamic journal and keeps second apply a no-op', async () => {
    const directory = await mkdtemp(
      join(tmpdir(), 'workshop-current-lineage-test-'),
    );
    temporaryDirectories.push(directory);

    const lineage = await freezeWorkshopMigrationLineage(directory);
    const { evidence } = await verifyPGliteCurrentLineage(lineage);

    const journal = await readFile(join(directory, 'meta/_journal.json'), 'utf8');
    expect(evidence.migrationCount).toBe(lineage.plan.length);
    expect(journal.endsWith('\n')).toBe(true);
    expect(evidence.firstApplyCount).toBe(lineage.plan.length);
    expect(evidence.secondApplyCount).toBe(0);
    expect(evidence.policy.functionCount).toBeGreaterThan(0);
    expect(evidence.policy.hardenedInvokerFunctionCount)
      .toBe(evidence.policy.functionCount);
    expect(evidence.policy.validatedConstraintCount)
      .toBe(evidence.catalogSummary.constraints.count);
    expect(evidence.policy.validReadyIndexCount)
      .toBe(evidence.catalogSummary.indexes.count);
    expect(evidence.policy.enabledTriggerCount)
      .toBe(evidence.catalogSummary.triggers.count);
  });

  it('keeps deployment compatibility aligned with the current lineage', async () => {
    const directory = await mkdtemp(
      join(tmpdir(), 'workshop-current-lineage-compatibility-test-'),
    );
    temporaryDirectories.push(directory);

    const lineage = await freezeWorkshopMigrationLineage(directory);
    const verification = await verifyPGliteCurrentLineage(lineage);
    const runtimeManifest = createWorkshopCatalogManifest(
      normalizeWorkshopCatalogRuntimeOwnership(verification.catalog),
    );

    expect(verification.evidence.catalogManifestSha256)
      .toBe(workshopDatabaseCatalogManifestSha256);
    expect(sha256(JSON.stringify(runtimeManifest)))
      .toBe(workshopDatabaseRuntimeCatalogManifestSha256);
  });

  it('keeps the official PostgreSQL gate cached, pinned, and network-isolated', async () => {
    const currentVerifierSource = await readFile(new URL(
      './verify-current-lineage-postgres17.ts',
      import.meta.url,
    ), 'utf8');
    const initialVerifierSource = await readFile(new URL(
      './verify-rebaseline-postgres17.ts',
      import.meta.url,
    ), 'utf8');
    const harnessSource = await readFile(new URL(
      './local-postgres17.ts',
      import.meta.url,
    ), 'utf8');

    expect(harnessSource).toContain(
      'postgres@sha256:a426e44bac0b759c95894d68e1a0ac03ecc20b619f498a91aae373bf06d8508d',
    );
    expect(harnessSource).toContain("'--pull=never'");
    expect(harnessSource).toContain("'--network=none'");
    expect(harnessSource).toContain('publishedHostPorts: 0');
    expect(harnessSource).toContain(
      "'--env=POSTGRES_HOST_AUTH_METHOD=trust'",
    );
    expect(harnessSource).not.toMatch(/docker\(\s*\[\s*['"]pull['"]/u);
    expect(harnessSource).not.toMatch(/['"]--publish(?:=|['"])/u);
    expect(harnessSource).not.toMatch(/['"]-p['"]|['"]--expose(?:=|['"])/u);
    expect(harnessSource).not.toContain('process.env');
    expect(harnessSource).not.toContain('DATABASE_URL');
    expect(harnessSource).not.toMatch(/PASSWORD|TOKEN|SECRET/u);
    expect(currentVerifierSource).toContain(
      'workshopMigrationTimeouts[migration.phase]',
    );
    expect(currentVerifierSource).not.toContain(
      "set local statement_timeout = '5min'",
    );
    for (const source of [currentVerifierSource, initialVerifierSource]) {
      expect(source).toContain('startLocalPostgres17');
      expect(source).toContain('stopLocalPostgres17');
      expect(source).not.toContain('spawn(');
      expect(source).not.toContain('POSTGRES_PASSWORD');
    }
  });

  it('keeps multi-backend invariants and Draft WAL budgets in the PG17 gate', async () => {
    const [verifierSource, concurrencySource, draftStorageSource] =
      await Promise.all([
        readFile(new URL(
          './verify-current-lineage-postgres17.ts',
          import.meta.url,
        ), 'utf8'),
        readFile(new URL(
          './postgres17-concurrency-suite.ts',
          import.meta.url,
        ), 'utf8'),
        readFile(new URL(
          './draft-storage-postgres17.ts',
          import.meta.url,
        ), 'utf8'),
      ]);

    expect(verifierSource).toContain('verifyPostgres17ConcurrentInvariants');
    expect(verifierSource).toContain('verifyDraftStoragePostgres17');
    expect(concurrencySource).toContain('pg_backend_pid()');
    expect(concurrencySource).toContain('lock table public.workshop_role_grants');
    expect(concurrencySource).toContain('pg_advisory_xact_lock');
    expect(concurrencySource).toContain('claim_token');
    expect(concurrencySource).toContain('and revision = 0');
    expect(concurrencySource).toContain('omittedBaseInsertInitialized');
    expect(concurrencySource).toContain('mismatchedBaseInsertRejected');
    expect(concurrencySource).toContain('laterTransactionSliceRejected');
    expect(concurrencySource).toContain(
      'sameTransactionCasAndSliceSucceeded',
    );
    expect(concurrencySource).toContain(
      'Workshop Draft base identity must equal its initial content identity',
    );
    expect(concurrencySource).toContain(
      'Workshop Draft slices require a parent CAS in the current transaction',
    );
    expect(draftStorageSource).toContain("pg_stat_reset_shared('wal')");
    expect(draftStorageSource).toContain('pg_stat_wal');
    expect(draftStorageSource).toContain('pg_current_wal_insert_lsn');
    expect(draftStorageSource).toContain('pg_column_size');
    expect(draftStorageSource).toContain('pg_total_relation_size');
    expect(draftStorageSource).toContain('minimumWalReductionRatio = 16');
  });
});
