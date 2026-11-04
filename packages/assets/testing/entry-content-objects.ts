import type { PGlite } from '@electric-sql/pglite';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';

export type TestEntryContentObject = Readonly<{
  source: Readonly<{ privateObjectId: string; blobId: string; byteLength: number }>;
  sha256: string;
  resource: Readonly<{ type: string; contentVersion: number }>;
}>;

/**
 * Active private entry-content objects, as an attached upload leaves them,
 * charged to their uploader. References inserted afterwards go through the
 * counting trigger as they do in production.
 */
export async function seedTestEntryContentObjects(
  database: Pick<PGlite, 'exec' | 'query'>,
  input: Readonly<{
    profileId: string;
    packageRecordId: string;
    draftId: string;
    /** An entry identity of the package that records each upload's attachment. */
    attachedEntryId: string;
    objects: readonly TestEntryContentObject[];
    environment?: 'preview' | 'production';
  }>,
): Promise<void> {
  const environment = input.environment ?? 'preview';
  await withReplicaFixtureWrites(database, async () => {
    for (const object of input.objects) {
      const uploadIntentId = `01890d57-02d8-7cc1-98a2-${object.sha256.slice(0, 12)}`;
      const kind = object.resource.type === 'regex' ? 'regex_entry' : 'script_entry';
      const pathname = `packages/${input.packageRecordId}/entry-content/${object.sha256}.json`;
      await database.query(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, resource_kind, state, declared_byte_length, declared_media_type, reserved_bytes,
          private_object_id, resolved_private_object_id, upload_deadline_at, ready_at,
          attachment_fingerprint, attached_entry_id, attached_draft_revision, attached_at,
          quota_released_at, created_at, updated_at
        ) values (
          $1, $1, $2, $3, $4, $5, $6, 'attached', $7, 'application/json', 0,
          $8, $8, '2026-07-19T00:03:00.000Z', '2026-07-19T00:01:00.000Z',
          $9, $10, 1, '2026-07-19T00:02:00.000Z',
          '2026-07-19T00:01:00.000Z', '2026-07-19T00:00:00.000Z', '2026-07-19T00:02:00.000Z'
        )
      `, [
        uploadIntentId, input.profileId, input.packageRecordId, input.draftId, environment, kind,
        object.source.byteLength, object.source.privateObjectId, 'e'.repeat(64),
        input.attachedEntryId.replace(/^entry_/u, ''),
      ]);
      await database.query(`
        insert into workshop_private_image_objects (
          private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
          environment, resource_kind, state, pathname, blob_url, blob_id, sha256, mime_type,
          normalizer_version, byte_length, entry_content_version, etag, reference_count, unreferenced_at,
          created_at, updated_at
        ) values (
          $1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, $10, 'application/json',
          'entry-content-canonical-json-v1', $11, $12, $13, 0, '2026-07-19T00:02:00.000Z',
          '2026-07-19T00:01:00.000Z', '2026-07-19T00:02:00.000Z'
        )
      `, [
        object.source.privateObjectId, uploadIntentId, input.profileId, input.packageRecordId, environment, kind,
        pathname, `https://private.example/${pathname}`, object.source.blobId, object.sha256,
        object.source.byteLength, object.resource.contentVersion, `etag-${object.sha256.slice(0, 16)}`,
      ]);
      await database.query(`
        update workshop_profile_usage
        set unpublished_private_blob_bytes = unpublished_private_blob_bytes + $1
        where profile_id = $2
      `, [object.source.byteLength, input.profileId]);
    }
  });
}
