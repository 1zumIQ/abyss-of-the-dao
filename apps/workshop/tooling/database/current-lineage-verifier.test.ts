import {
  mkdtemp,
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

    expect(evidence.migrationCount).toBe(lineage.plan.length);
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
});
