import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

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
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, package_id, version, kind,
      environment, store, store_identity, public_origin, pathname, sha256,
      byte_length, mime_type, status, url, etag, content_type,
      updated_by_attempt_id, updated_by_generation, updated_by_workflow_run_id,
      written_at, verified_at
    ) values (
      $1, $2, 0, $3, $4, $5, $6, '1.2.3', 'artifact',
      'preview', 'private', 'workshop-preview-blob-private',
      'https://private.example', $7, $8, 2048, 'application/octet-stream',
      'verified', $9, $10, 'application/octet-stream',
      $11, 1, 'fixture-workflow', now(), now()
    )
  `, [
    artifactObjectId,
    releasePublicationId,
    'b'.repeat(64),
    'c'.repeat(64),
    packageRecordId,
    packageId,
    pathname,
    sha256,
    privateUrl,
    etag,
    '019b1022-8a8e-7a86-96e8-000000000005',
  ]);
  await testDatabase.database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, approval_decision_id,
      submission_id, package_record_id, work_item_id, snapshot_id,
      snapshot_hash, validation_run_id, ruleset_version,
      ruleset_manifest_hash, report_hash, content_hash, package_id, version,
      display_name, summary, environment, build_plan_envelope, build_plan_hash,
      build_envelope, build_hash, build_profile_hash, authoring_snapshot_hash,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      artifact_store, artifact_store_identity, artifact_pathname, artifact_url,
      artifact_download_url, artifact_etag, artifact_sha256,
      artifact_byte_length, artifact_content_type
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, 'rules-v1', $11, $12, $13, $14, '1.2.3',
      'Private fixture', 'Private artifact fact', 'preview',
      '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb, $15,
      '{"schemaVersion":1,"data":{}}'::jsonb, $16, $17, $18,
      '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $19, 1,
      'Ed25519', 'preview-key', 'preview', $20,
      'private', 'workshop-preview-blob-private', $21, $22,
      null, $23, $24, 2048, 'application/octet-stream'
    )
  `, [
    releaseId,
    releasePublicationId,
    '019b1022-8a8e-7a86-96e8-000000000006',
    '019b1022-8a8e-7a86-96e8-000000000007',
    '019b1022-8a8e-7a86-96e8-000000000008',
    packageRecordId,
    '019b1022-8a8e-7a86-96e8-000000000009',
    '019b1022-8a8e-7a86-96e8-00000000000a',
    'd'.repeat(64),
    '019b1022-8a8e-7a86-96e8-00000000000b',
    'e'.repeat(64),
    'f'.repeat(64),
    '1'.repeat(64),
    packageId,
    '2'.repeat(64),
    '3'.repeat(64),
    '4'.repeat(64),
    '5'.repeat(64),
    '6'.repeat(64),
    artifactObjectId,
    pathname,
    privateUrl,
    etag,
    sha256,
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
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      signingKeyId: 'preview-key',
    });
  });

  it('fails closed for mismatched, incomplete, public, or cross-environment facts', async () => {
    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set etag = 'mismatched-etag'
      where object_id = $1
    `, [artifactObjectId]);
    await expect(readFact()).resolves.toBeNull();

    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set etag = $2, content_type = 'application/vnd.daoyuan.dymod+zip'
      where object_id = $1
    `, [artifactObjectId, etag]);
    await testDatabase.database.query(`
      update workshop_package_releases
      set artifact_content_type = 'application/vnd.daoyuan.dymod+zip'
      where release_id = $1
    `, [releaseId]);
    await expect(readFact()).resolves.toBeNull();

    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set content_type = 'application/octet-stream',
          status = 'written', verified_at = null
      where object_id = $1
    `, [artifactObjectId]);
    await testDatabase.database.query(`
      update workshop_package_releases
      set artifact_content_type = 'application/octet-stream'
      where release_id = $1
    `, [releaseId]);
    await expect(readFact()).resolves.toBeNull();

    await testDatabase.database.query(`
      update workshop_release_publication_objects
      set status = 'verified', verified_at = now(), store = 'public',
          store_identity = 'workshop-preview-blob-public',
          download_url = $2
      where object_id = $1
    `, [artifactObjectId, `${privateUrl}?download=1`]);
    await testDatabase.database.query(`
      update workshop_package_releases
      set artifact_store = 'public',
          artifact_store_identity = 'workshop-preview-blob-public',
          artifact_download_url = $2
      where release_id = $1
    `, [releaseId, `${privateUrl}?download=1`]);
    await expect(readFact()).resolves.toBeNull();

    await expect(testDatabase.execute((database) => database.transaction(
      (transaction) => readDrizzlePrivateArtifactFact(transaction, {
        packageId,
        version: '1.2.3',
        environment: 'production',
      }),
    ))).resolves.toBeNull();
  });
});
