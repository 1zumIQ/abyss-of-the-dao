import { beforeEach, describe, expect, it } from 'vitest';

import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { seedWorkshopAuthoringDraft } from '@daoyuan/database/testing/workshop/fixtures';
import { workshopAuthoringDrafts, workshopAuthoringDraftSlices } from '@daoyuan/database/workshop/schema';
import { eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { encodeAuthoringDraftForStorage } from './draft-storage';
import { encodeAuthoringDraftSliceForStorage } from './draft-slice-storage';
import { readAuthoringDraftProjections, type AuthoringDraftReadSelection } from './draft-read-projection';
import { readMaterializedAuthoringDraft } from './drizzle-draft-slices';
import { runPromise } from '@daoyuan/effect-kit/run';

const draftId = '01890d57-02d8-7cc1-98a1-123456789ab1';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab2';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789ab3';
const profileId = '01890d57-02d8-7cc1-98a1-123456789ab4';
const stylePath = 'assets/theme.css';
let testDatabase: WorkshopPGliteTestDatabase;
let draft: AuthoringDraftData;

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  draft = {
    ...createDraftEntry(createBlankAuthoringDraft('Snow'), { type: 'worldbook', label: '雪境' }, {
      entryId: () => entryId, regexId: () => '',
    }).draft,
    styles: { [stylePath]: '雪😀\\"\n' },
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [stylePath], openingPresetOrder: [], scriptOrder: [] },
  };
  const encoded = encodeAuthoringDraftForStorage(draft);
  await withReplicaFixtureWrites(testDatabase.database, () => seedWorkshopAuthoringDraft(testDatabase, {
    draftId, workItemId, revision: 0, contentEnvelope: encoded.envelope,
    contentHash: encoded.contentHash, payloadBytes: encoded.payloadBytes, createdByProfileId: profileId,
  }));
});

function read(selection: AuthoringDraftReadSelection) {
  return testDatabase.execute((db) => db.transaction(async (transaction) => (
    (await runPromise(readAuthoringDraftProjections(transaction, [draftId], selection))).get(draftId)
  )));
}

async function replaceBaseData(data: unknown) {
  const envelope = { schemaVersion: 2, data };
  const canonical = canonicalizeJson(envelope);
  const hash = createHash('sha256').update(canonical, 'utf8').digest('hex');
  await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
    update workshop_authoring_drafts set content_envelope = $1::jsonb,
      content_hash = $2, base_content_hash = $2, payload_bytes = $3, base_payload_bytes = $3
    where draft_id = $4
  `, [JSON.stringify(envelope), hash, Buffer.byteLength(canonical, 'utf8'), draftId]));
}

/** Stores an encoded slice at the Draft's revision 1. */
function insertSlice(
  address: Parameters<typeof encodeAuthoringDraftSliceForStorage>[0],
  slice: ReturnType<typeof encodeAuthoringDraftSliceForStorage>,
) {
  return testDatabase.execute((db) => db.insert(workshopAuthoringDraftSlices).values({
    draftId, draftRevision: 1, kind: address.kind, itemKey: address.itemKey,
    valueEnvelope: slice.envelope, valueHash: slice.contentHash, valueBytes: slice.payloadBytes,
  }));
}

describe('selective persisted Draft reads', () => {
  it('reads fixed sections, body-free lists and selected items from a current base', async () => {
    await expect(read({ fixed: ['basic', 'relations', 'readme', 'assets', 'opening_presets'],
      summary: true, entryList: true, styleList: true, entryId: null, stylePath: null,
    })).resolves.toEqual({
      draftId, revision: 0,
      basic: { version: draft.version, displayName: draft.displayName, summary: draft.summary, tags: draft.tags },
      relations: { dependencies: draft.dependencies, conflicts: draft.conflicts },
      readme: null, assets: {}, openingPresets: { openingPresets: {}, openingPresetOrder: [] },
      summary: { displayName: 'Snow', dependencyCount: 0, conflictCount: 0, entryCount: 1, assetCount: 0, styleCount: 1, hasReadme: false },
      entryList: [{ entryId, type: 'worldbook', operation: 'add', localId: 0, label: '雪境', order: 0 }],
      styleList: [{ path: stylePath, order: 0, byteLength: Buffer.byteLength(draft.styles[stylePath]!, 'utf8') }],
      entry: { entryId, entry: draft.entries[entryId] }, style: { path: stylePath, content: draft.styles[stylePath] },
    });
  });

  it('keeps an owning tombstone from exposing the immutable base again', async () => {
    const entrySlice = encodeAuthoringDraftSliceForStorage({ kind: 'entry', itemKey: entryId }, { present: false });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query('update workshop_authoring_drafts set revision = 1 where draft_id = $1', [draftId]);
      await insertSlice({ kind: 'entry', itemKey: entryId }, entrySlice);
    });
    await expect(read({ entryId })).resolves.toMatchObject({ entry: null });
    await expect(read({ entryList: true })).rejects.toMatchObject({ code: 'PROJECTION_ORDER_INVALID' });
  });

  it.each(['type', 'identity'] as const)('classifies persisted entry %s inconsistencies', async (invariant) => {
    const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab5';
    await replaceBaseData(invariant === 'type'
      ? { ...draft, ordering: { ...draft.ordering, worldbookOrder: [], regexOrder: [entryId] } }
      : {
          ...draft,
          entries: { ...draft.entries, [secondEntryId]: draft.entries[entryId] },
          ordering: { ...draft.ordering, worldbookOrder: [entryId, secondEntryId] },
        });

    await expect(read({ entryList: true })).rejects.toMatchObject({
      code: invariant === 'type'
        ? 'PROJECTION_ENTRY_TYPE_MISMATCH'
        : 'PROJECTION_ENTRY_IDENTITY_DUPLICATE',
    });
  });

  it('distinguishes an absent required README from a legitimate JSON null', async () => {
    await expect(read({ fixed: ['readme'] })).resolves.toMatchObject({ readme: null });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_authoring_drafts set content_envelope = content_envelope #- '{data,readme}' where draft_id = $1
    `, [draftId]));
    await expect(read({ fixed: ['readme'] })).rejects.toMatchObject({ code: 'PROJECTION_VALUE_INVALID', cause: expect.any(TypeError) });
  });

  it('retains the selected slice hash and revision checks', async () => {
    const slice = encodeAuthoringDraftSliceForStorage({ kind: 'readme', itemKey: '' }, { present: true, value: 'Changed' });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query('update workshop_authoring_drafts set revision = 1 where draft_id = $1', [draftId]);
      await insertSlice({ kind: 'readme', itemKey: '' }, slice);
    });
    await expect(read({ fixed: ['readme'] })).resolves.toMatchObject({ readme: 'Changed' });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_authoring_draft_slices set value_hash = $1 where draft_id = $2
    `, ['0'.repeat(64), draftId]));
    await expect(read({ fixed: ['readme'] })).rejects.toMatchObject({ code: 'SLICE_CONTENT_HASH_MISMATCH' });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_authoring_draft_slices set value_hash = $1, draft_revision = 2 where draft_id = $2
    `, [slice.contentHash, draftId]));
    await expect(read({ fixed: ['readme'] })).rejects.toMatchObject({ code: 'SLICE_REVISION_INVALID' });
  });

  it('does not transfer a large immutable base value when an owning slice replaces it', async () => {
    await replaceBaseData({ ...draft, readme: 'r'.repeat(1024 * 1024) });
    const readme = 'Short replacement';
    const current = encodeAuthoringDraftForStorage({ ...draft, readme });
    const slice = encodeAuthoringDraftSliceForStorage({ kind: 'readme', itemKey: '' }, { present: true, value: readme });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`update workshop_authoring_drafts set
        revision = 1, content_hash = $1, payload_bytes = $2 where draft_id = $3`,
      [current.contentHash, current.payloadBytes, draftId]);
      await insertSlice({ kind: 'readme', itemKey: '' }, slice);
    });
    const queries: QueryLogEntry[] = [];
    const result = await inLoggedTransaction(testDatabase.database, queries, (transaction) => (
      runPromise(readAuthoringDraftProjections(transaction, [draftId], { fixed: ['readme'] }))
    ));
    expect(result.get(draftId)?.readme).toBe(readme);
    const query = queries.find(({ query: statement }) => statement.startsWith('select'));
    if (!query) throw new Error('Expected the read projection statement');
    const wire = await testDatabase.database.query(query.query, [...query.params]);
    expect(Buffer.byteLength(JSON.stringify(wire.rows), 'utf8')).toBeLessThan(4096);
  });

  it('reads shipped V1 field paths and defaults', async () => {
    const historical = '{"schemaVersion":1,"data":{"version":"1.0.0","displayName":"Legacy","summary":"","tags":[],"dependencies":{},"conflicts":{},"entries":{},"ordering":{"worldbookOrder":[],"regexOrder":[],"styleOrder":[]},"readme":null,"styles":{},"assets":{}}}';
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_authoring_drafts set content_envelope = $1::jsonb where draft_id = $2
    `, [historical, draftId]));
    await expect(read({ fixed: ['basic', 'opening_presets'], entryList: true, styleList: true }))
      .resolves.toMatchObject({ basic: { displayName: 'Legacy' }, openingPresets: { openingPresets: {}, openingPresetOrder: [] }, entryList: [], styleList: [] });
  });

  it('limits validation to selected UI content and preserves the complete materializer gate', async () => {
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_authoring_drafts set content_envelope = jsonb_set(content_envelope, '{data,styles}', $1::jsonb) where draft_id = $2
    `, [JSON.stringify({ [stylePath]: 123 }), draftId]));
    await expect(read({ fixed: ['basic'] })).resolves.toMatchObject({ basic: { displayName: 'Snow' } });
    await expect(read({ stylePath })).rejects.toThrow();
    await expect(testDatabase.execute((db) => db.transaction(async (transaction) => {
      const [row] = await transaction.select({
        draftId: workshopAuthoringDrafts.draftId, revision: workshopAuthoringDrafts.revision,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope, contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes, baseContentHash: workshopAuthoringDrafts.baseContentHash,
        basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId));
      if (!row) throw new Error('Expected the persisted fixture');
      return readMaterializedAuthoringDraft(transaction, row);
    }))).rejects.toMatchObject({ code: 'CONTENT_HASH_MISMATCH' });
  });

  it.each(['blob', 'path', 'key'])('rejects the selected asset-map %s invariant violation', async (violation) => {
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab5';
    const otherAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab6';
    const blobId = `sha256:${'a'.repeat(64)}`;
    const asset = { label: 'Cover', path: 'assets/cover.webp', blobId,
      source: { kind: 'inherited_release', releaseId: workItemId, assetId, blobId } };
    const assets = violation === 'path'
      ? { [assetId]: asset, [otherAssetId]: { ...asset, source: { ...asset.source, assetId: otherAssetId } } }
      : { [assetId]: { ...asset, source: { ...asset.source,
          ...(violation === 'blob' ? { blobId: `sha256:${'b'.repeat(64)}` } : { assetId: otherAssetId }),
        } } };
    await replaceBaseData({ ...draft, assets });
    await expect(read({ fixed: ['assets'] })).rejects.toThrow();
  });

  it('rejects a selected opening-preset collection with incomplete ordering', async () => {
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab5';
    const presets = { [presetId]: { displayName: '山中人', scope: 'partial', values: { protagonist: { identity: '来自山林' } } } };
    await replaceBaseData({ ...draft, openingPresets: presets });
    await expect(read({ fixed: ['opening_presets'] })).rejects.toThrow();
  });
});
