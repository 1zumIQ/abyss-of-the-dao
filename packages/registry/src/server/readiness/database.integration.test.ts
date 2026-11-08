import { afterEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryReadinessDatabasePort } from './database';

let testDatabase: WorkshopPGliteTestDatabase | undefined;

afterEach(async () => {
  await testDatabase?.close();
  testDatabase = undefined;
});

describe('Workshop Registry readiness database', () => {
  it('pins a published generation even after the durable head advances', async () => {
    testDatabase = await createWorkshopPGliteTestDatabase();
    const database = testDatabase.database;
    const ids = ['0198467b-8c00-7000-8000-000000000001', '0198467b-8c00-7000-8000-000000000002'];
    await withReplicaFixtureWrites(database, async () => {
      for (const [offset, snapshotId] of ids.entries()) {
        const generation = offset + 1;
        const objectId = `0198467b-8c00-7000-8000-00000000001${generation}`;
        const hash = String(generation).repeat(64);
        const pathname = `workshop-static/registry/v1/indexes/${hash}.json`;
        await database.query(`insert into workshop_registry_objects (
          object_id, environment, trust_domain, store_identity, kind, pathname,
          canonical_sha256, canonical_byte_length, representation_sha256,
          representation_byte_length, status, url, etag, written_at, verified_at
        ) values ($1, 'preview', 'preview', 'workshop-preview-blob-public', 'index',
          $2, $3, 10, $3, 10, 'verified', $4, $5, now(), now())`,
        [objectId, pathname, hash, `https://workshop-content.example/${pathname}`, `index-${generation}`]);
        await database.query(`insert into workshop_registry_snapshots (
          snapshot_id, request_id, environment, trust_domain, generation,
          source_hash, index_object_id, index_pathname, index_sha256, index_byte_length,
          status, descriptor_envelope, descriptor_hash, published_pointer_etag,
          objects_verified_at, published_at
        ) values ($1, $1, 'preview', 'preview', $2, $3, $4, $5, $3, 10,
          'published', $6::jsonb, $3, $7, now(), now())`,
        [snapshotId, generation, hash, objectId, pathname, JSON.stringify({
          trustDomain: 'preview', generation: String(generation), indexPath: pathname,
          indexSha256: hash, indexByteLength: 10,
        }), `pointer-${generation}`]);
      }
      await database.query(`insert into workshop_registry_heads (trust_domain, snapshot_id)
        values ('preview', $1)`, [ids[1]]);
    });
    const port = createDrizzleRegistryReadinessDatabasePort('preview', testDatabase.execute);
    const signal = new AbortController().signal;

    await expect(port.readState({ signal })).resolves.toMatchObject({
      snapshot: { snapshotId: ids[1], generation: '2' },
    });
    await expect(port.readState({ signal, generation: '1' })).resolves.toMatchObject({
      snapshot: { snapshotId: ids[0], generation: '1', publishedPointerEtag: 'pointer-1' },
      indexObject: { canonicalByteLength: 10, etag: 'index-1' },
    });
    await expect(port.readState({ signal, generation: '3' })).resolves.toBeNull();
  });

  it('reads the consolidated Registry schema without a current head', async () => {
    testDatabase = await createWorkshopPGliteTestDatabase();
    const port = createDrizzleRegistryReadinessDatabasePort(
      'preview',
      testDatabase.execute,
    );

    await expect(port.readState({
      signal: new AbortController().signal,
    })).resolves.toBeNull();
  });
});
