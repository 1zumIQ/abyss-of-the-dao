import { randomUUID } from 'node:crypto';

import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDER_GROUPS,
  workshopEntryArchivePath,
  workshopEntryOrderGroup,
} from '@daoyuan/domain/entry-content/facts';
import { authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';
import { authoringDraftSliceCodec } from '@daoyuan/domain/mod-content/draft-slices';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import { validationSnapshotCodec } from '@daoyuan/domain/submission/validation-snapshot';
import { publicationBuildCodec, publicationBuildPlanCodec } from '@daoyuan/publication/domain';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain/snapshot-publication';

/**
 * The Database keeps its own SQL for entry kinds and version gates. These
 * checks evaluate the migrated constraints themselves, so drift between them
 * and the entry-content facts or the owning codecs fails here.
 */
let testDatabase: Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;
let database: PGlite;

beforeAll(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
});

afterAll(async () => {
  await testDatabase?.close();
});

async function enumLabels(typeName: string): Promise<readonly string[]> {
  const { rows } = await database.query<{ enumlabel: string }>(`
    select e.enumlabel from pg_type t join pg_enum e on e.enumtypid = t.oid
    where t.typname = $1 order by e.enumsortorder
  `, [typeName]);
  return rows.map(({ enumlabel }) => enumlabel);
}

/**
 * Whether one CHECK constraint admits a row whose other columns are NULL. A
 * CHECK passes unless its expression is false, so NULL columns never decide.
 */
async function admits(table: string, constraint: string, row: Readonly<Record<string, unknown>>): Promise<boolean> {
  const { rows: [definition] } = await database.query<{ definition: string }>(`
    select pg_get_constraintdef(c.oid) as definition from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    where t.relname = $1 and c.conname = $2 and c.contype = 'c'
  `, [table, constraint]);
  if (!definition) throw new Error(`Missing constraint ${table}.${constraint}`);
  const expression = definition.definition.replace(/^CHECK /u, '');
  const { rows: [result] } = await database.query<{ admitted: boolean }>(
    `select (${expression}) is distinct from false as admitted
      from jsonb_populate_record(null::public.${table}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
  return result!.admitted;
}

const entryId = () => `entry_${randomUUID()}`;
const releaseEntry = (kind: string, orderGroup: string, archivePath: string) => ({
  kind,
  order_group: orderGroup,
  archive_path: archivePath,
  ordinal: 0,
  byte_length: 1,
  content_hash: 'a'.repeat(64),
});

describe('Workshop release-entry storage and entry-content facts', () => {
  const kinds = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

  it('stores exactly the current entry kinds and order groups', async () => {
    expect([...await enumLabels('workshop_package_release_entry_kind')].sort()).toEqual([...kinds].sort());
    expect([...await enumLabels('workshop_package_release_entry_order_group')].sort())
      .toEqual([...WORKSHOP_ENTRY_ORDER_GROUPS].sort());
  });

  it('admits each kind only in its own order group and archive directory', async () => {
    for (const kind of kinds) {
      const archivePath = workshopEntryArchivePath(kind, entryId());
      for (const orderGroup of WORKSHOP_ENTRY_ORDER_GROUPS) {
        expect(await admits(
          'workshop_package_release_entries',
          'workshop_package_release_entries_order_shape',
          releaseEntry(kind, orderGroup, archivePath),
        ), `${kind} in ${orderGroup}`).toBe(orderGroup === workshopEntryOrderGroup(kind));
      }
      expect(await admits(
        'workshop_package_release_entries',
        'workshop_package_release_entries_path',
        releaseEntry(kind, workshopEntryOrderGroup(kind), archivePath),
      ), archivePath).toBe(true);
    }
    expect(await admits(
      'workshop_package_release_entries',
      'workshop_package_release_entries_path',
      releaseEntry(kinds[0]!, workshopEntryOrderGroup(kinds[0]!), `unknown/${entryId()}.json`),
    )).toBe(false);
  });
});

describe('Workshop envelope version gates', () => {
  const completedRun = {
    status: 'completed',
    report_envelope: { schemaVersion: 1, data: {} },
    report_hash: 'a'.repeat(64),
    error_count: 0,
    warning_count: 0,
    info_count: 0,
    submission_content_hash: 'b'.repeat(64),
    submission_payload_bytes: 1,
  };
  // Columns the gate binds to the envelope; every other column stays NULL.
  const gates = [
    ['workshop_authoring_drafts', 'workshop_authoring_drafts_content_envelope', 'content_envelope', authoringDraftCodec, {}],
    ['workshop_authoring_draft_slices', 'workshop_authoring_draft_slices_value_envelope', 'value_envelope', authoringDraftSliceCodec, {}],
    ['workshop_validation_snapshots', 'workshop_validation_snapshots_content_envelope', 'content_envelope', validationSnapshotCodec, {}],
    [
      'workshop_validation_runs',
      'workshop_validation_runs_result_shape',
      'submission_candidate_envelope',
      submissionContentCodec,
      completedRun,
    ],
    [
      'workshop_package_release_authoring_snapshots',
      'workshop_package_release_authoring_snapshots_envelope',
      'snapshot_envelope',
      packageReleaseAuthoringSnapshotCodec,
      {},
    ],
    [
      'workshop_release_publications',
      'workshop_release_publications_execution_input',
      'input_envelope',
      publicationBuildPlanCodec,
      { planned_release_id: randomUUID() },
    ],
    ['workshop_publication_builds', 'workshop_publication_builds_hashes', 'build_envelope', publicationBuildCodec, {}],
    [
      'workshop_registry_publication_requests',
      'workshop_registry_requests_source',
      'source_envelope',
      registrySnapshotPublicationSourceCodec,
      {},
    ],
  ] as const;

  it.each(gates)('%s admits every version its codec reads and no later one', async (
    table,
    constraint,
    column,
    codec,
    bound,
  ) => {
    const admitted: number[] = [];
    for (let version = 0; version <= codec.schemaVersion + 1; version += 1) {
      const row = { ...bound, [column]: { schemaVersion: version, data: {} } };
      if (await admits(table, constraint, row)) admitted.push(version);
    }
    expect(admitted).toEqual(Array.from({ length: codec.schemaVersion }, (_, index) => index + 1));
  });
});
