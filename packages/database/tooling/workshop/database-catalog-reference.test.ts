import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  assertEmbeddedPostgresVersion,
  readCatalogRuntimeProvenance,
  refreshCatalogRuntimeReference,
  serializeWorkshopPrelaunchCatalogReference,
} from './catalog-runtime-provenance';
import { workshopPrelaunchCatalogReference } from './database-catalog-reference';
import { readWorkshopConsolidationReference } from './database-consolidation-reference';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (directory) => rm(directory, { recursive: true, force: true }),
  ));
});

describe('Workshop catalog runtime provenance', () => {
  it('locates both pinned catalog readers without changing their source identity', async () => {
    const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
    const consolidation = await readWorkshopConsolidationReference();
    for (const { generator } of [workshopPrelaunchCatalogReference, consolidation]) {
      await expect(assertCatalogReaderProvenance(
        resolve(repositoryRoot, generator.sourcePath),
        generator.sourceSha256,
      )).resolves.toBe(generator.sourceSha256);
    }
  });

  it('reads the installed resolved versions matching the pinned runtime contract', async () => {
    const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
    const provenance = await readCatalogRuntimeProvenance(packageRoot);

    expect(provenance).toEqual({
      pglite: workshopPrelaunchCatalogReference.runtime.pglite,
      drizzleOrm: workshopPrelaunchCatalogReference.runtime.drizzleOrm,
    });
  });

  it('rejects mismatched resolved versions with a re-pin hint', () => {
    expect(() => assertCatalogRuntimeProvenance(
      { pglite: '0.6.0', drizzleOrm: '0.45.2' },
      workshopPrelaunchCatalogReference.runtime,
    )).toThrow(/database-consolidation-reference\.json, then confirm parity with pnpm --filter @daoyuan\/database db:verify-rebaseline\.$/);
    expect(() => assertCatalogRuntimeProvenance(
      {
        pglite: workshopPrelaunchCatalogReference.runtime.pglite,
        drizzleOrm: workshopPrelaunchCatalogReference.runtime.drizzleOrm,
      },
      workshopPrelaunchCatalogReference.runtime,
    )).not.toThrow();
  });

  it('matches the embedded server version by major.minor prefix', () => {
    expect(assertEmbeddedPostgresVersion('18.3', '18.3')).toBe('18.3');
    expect(assertEmbeddedPostgresVersion('18.3 (PGlite 0.5.4)', '18.3'))
      .toBe('18.3');
    expect(() => assertEmbeddedPostgresVersion('18.2', '18.3'))
      .toThrow(/db:verify-rebaseline/);
  });

  it('rejects a changed catalog reader with a re-pin hint', async () => {
    await expect(assertCatalogReaderProvenance(
      fileURLToPath(new URL('./database-catalog-reference.ts', import.meta.url)),
      '0'.repeat(64),
    )).rejects.toThrow(/sourceSha256/);
  });

  it('serializes the committed fixture byte-identically', async () => {
    const fixtureText = await readFile(new URL(
      './database-catalog-reference.ts',
      import.meta.url,
    ), 'utf8');

    expect(serializeWorkshopPrelaunchCatalogReference(
      workshopPrelaunchCatalogReference,
    )).toBe(fixtureText);
  });

  it('re-pins only the runtime section and stays idempotent', async () => {
    const directory = await mkdtemp(
      join(tmpdir(), 'workshop-catalog-reference-test-'),
    );
    temporaryDirectories.push(directory);
    const fixturePath = join(directory, 'database-catalog-reference.ts');
    await writeFile(fixturePath, await readFile(new URL(
      './database-catalog-reference.ts',
      import.meta.url,
    ), 'utf8'), 'utf8');

    const newRuntime = {
      pglite: '9.9.9',
      embeddedPostgres: '9.9',
      drizzleOrm: '8.8.8',
    } as const;
    await refreshCatalogRuntimeReference(
      fixturePath,
      workshopPrelaunchCatalogReference,
      newRuntime,
    );
    const refreshed = await readFile(fixturePath, 'utf8');
    expect(refreshed).toContain("pglite: '9.9.9'");
    expect(refreshed).toContain("embeddedPostgres: '9.9'");
    expect(refreshed).toContain("drizzleOrm: '8.8.8'");
    expect(refreshed).toContain(
      "commit: '383a63fc5e11bf85f1abdad035c7da0a04d9065c'",
    );
    expect(refreshed).toContain(
      'af7d3d95d30d402bcfd641ebb1290c4dbfa5b2926403c3595d4ff468f0b41212',
    );

    const refreshedReference = {
      ...workshopPrelaunchCatalogReference,
      runtime: newRuntime,
    };
    await refreshCatalogRuntimeReference(
      fixturePath,
      refreshedReference,
      newRuntime,
    );
    expect(await readFile(fixturePath, 'utf8')).toBe(refreshed);
  });
});
