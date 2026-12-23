import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  assertEmbeddedPostgresVersion,
  readCatalogRuntimeProvenance,
} from './catalog-runtime-provenance';
import { readWorkshopConsolidationReference } from './database-consolidation-reference';

const { generator, runtime } = await readWorkshopConsolidationReference();

describe('Workshop catalog runtime provenance', () => {
  it('accepts the pinned catalog reader and rejects a changed one with a re-pin hint', async () => {
    const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
    const readerPath = resolve(repositoryRoot, generator.sourcePath);
    await expect(assertCatalogReaderProvenance(readerPath, generator.sourceSha256))
      .resolves.toBe(generator.sourceSha256);
    await expect(assertCatalogReaderProvenance(readerPath, '0'.repeat(64)))
      .rejects.toThrow(/sourceSha256/);
  });

  it('reads the installed resolved versions matching the pinned runtime contract', async () => {
    const provenance = await readCatalogRuntimeProvenance();

    expect(provenance).toEqual({ pglite: runtime.pglite, drizzleOrm: runtime.drizzleOrm });
    expect(() => assertCatalogRuntimeProvenance(provenance, runtime)).not.toThrow();
  });

  it('rejects mismatched resolved versions with a re-pin hint', () => {
    expect(() => assertCatalogRuntimeProvenance({ pglite: '0.6.0', drizzleOrm: '0.45.2' }, runtime))
      .toThrow(/database-consolidation-reference\.json, then confirm parity with pnpm --filter @daoyuan\/database db:verify-rebaseline\.$/);
  });

  it('matches the embedded server version by major.minor prefix', () => {
    expect(assertEmbeddedPostgresVersion('18.3', '18.3')).toBe('18.3');
    expect(assertEmbeddedPostgresVersion('18.3 (PGlite 0.5.4)', '18.3')).toBe('18.3');
    expect(() => assertEmbeddedPostgresVersion('18.2', '18.3')).toThrow(/db:verify-rebaseline/);
  });
});
