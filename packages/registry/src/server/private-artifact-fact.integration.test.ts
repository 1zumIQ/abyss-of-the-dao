import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';

import { readDrizzlePrivateArtifactFact } from './private-artifact-fact';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.private_fact`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-000000000001';
const releaseId = '019b1022-8a8e-7a86-96e8-000000000002';
const releasePublicationId = '019b1022-8a8e-7a86-96e8-000000000003';
const artifactObjectId = '019b1022-8a8e-7a86-96e8-000000000004';
const pathname =
  `packages/${packageRecordId}/releases/1.2.3/artifact.dymod`;
const sha256 = 'a'.repeat(64);
const etag = 'private-artifact-etag';
const privateUrl = `https://private.example/${pathname}`;

let testDatabase: WorkshopPGliteTestDatabase;

async function seedPrivateArtifact(): Promise<void> {
  await testDatabase.database.exec('set session_replication_role = replica');
  await testDatabase.database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, publisher_id, owner_profile_id,
      created_by_profile_id
    ) values ($1, 'mod', 'private_fact', $2, $3, $3)
  `, [
    packageRecordId,
    publisherId,
    '019b1022-8a8e-7a86-96e8-000000000010',
  ]);
  await testDatabase.database.query(`
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, version, kind,
      environment, store, store_identity, public_origin, pathname, sha256,
      byte_length, mime_type, status, url, etag, content_type,
      updated_by_attempt_id, updated_by_workflow_run_id,
      written_at, verified_at
    ) values (
      $1, $2, 0, $3, $4, $5, '1.2.3', 'artifact',
      'preview', 'private', 'workshop-preview-blob-private',
      'https://private.example', $6, $7, 2048, $10,
      'verified', $8, $9, $10,
      $11, 'fixture-workflow', now(), now()
    )
  `, [
    artifactObjectId,
    releasePublicationId,
    'b'.repeat(64),
    'c'.repeat(64),
    packageRecordId,
    pathname,
    sha256,
    privateUrl,
    etag,
    DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    '019b1022-8a8e-7a86-96e8-000000000005',
  ]);
  await testDatabase.database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, package_record_id,
      content_hash, version, display_name, summary, tags, environment,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id
    ) values (
      $1, $2, $3, $4, $5, '1.2.3',
      'Private fixture', 'Private artifact fact', array[]::text[], 'preview',
      '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $6, 1,
      'Ed25519', 'preview-key', 'preview', $7
    )
  `, [
    releaseId,
    releasePublicationId,
    '019b1022-8a8e-7a86-96e8-000000000006',
    packageRecordId,
    'd'.repeat(64),
    'e'.repeat(64),
    artifactObjectId,
  ]);
}

async function readFact() {
  return testDatabase.execute((database) => database.transaction(
    (transaction) => readDrizzlePrivateArtifactFact(transaction, {
      packageId,
      version: '1.2.3',
      environment: 'preview',
    }),
  ));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await seedPrivateArtifact();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('private artifact fact projection', () => {
  it('returns only a verified private object whose release and ledger identities agree', async () => {
    await expect(readFact()).resolves.toEqual({
      packageRecordId,
      packageId,
      version: '1.2.3',
      environment: 'preview',
      storeIdentity: 'workshop-preview-blob-private',
      pathname,
      etag,
      artifact: {
        sha256,
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      signingKeyId: 'preview-key',
    });
  });

  it('fails closed for incomplete, public, or cross-environment facts', async () => {
    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set content_type = $2
      where object_id = $1
    `, [artifactObjectId, DYMOD_ARTIFACT_MEDIA_TYPE]);
    await expect(readFact()).resolves.toBeNull();

    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set content_type = $2,
          status = 'written', verified_at = null
      where object_id = $1
    `, [artifactObjectId, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE]);
    await expect(readFact()).resolves.toBeNull();

    await expect(testDatabase.database.query(`
      update workshop_release_publication_objects
      set status = 'verified', verified_at = now(), store = 'public',
          store_identity = 'workshop-preview-blob-public',
          download_url = $2
      where object_id = $1
    `, [artifactObjectId, `${privateUrl}?download=1`])).rejects.toMatchObject({
      constraint: 'workshop_release_publication_objects_store',
    });

    await expect(testDatabase.execute((database) => database.transaction(
      (transaction) => readDrizzlePrivateArtifactFact(transaction, {
        packageId,
        version: '1.2.3',
        environment: 'production',
      }),
    ))).resolves.toBeNull();
  });
});
