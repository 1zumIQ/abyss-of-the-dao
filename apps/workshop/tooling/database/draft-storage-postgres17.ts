import { z } from 'zod';

import type { Postgres17SqlPort } from './local-postgres17';

type DraftStoragePostgres17Port = Readonly<{
  execute: (
    sql: string,
    label: string,
  ) => ReturnType<Postgres17SqlPort['execute']>;
  queryJsonRows: (
    query: string,
    label: string,
  ) => ReturnType<Postgres17SqlPort['queryJsonRows']>;
}>;

const lsnSchema = z.object({
  lsn: z.string().regex(/^[0-9A-F]+\/[0-9A-F]+$/u),
}).strict();
const walDeltaSchema = z.object({
  bytes: z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
}).strict();
const walStatsSchema = z.object({
  walBytes: z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u),
  walFpi: z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
  walRecords: z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
}).strict();
const storageStateSchema = z.object({
  columnBytes: z.number().int().positive(),
  payloadBytes: z.number().int().positive(),
  relationBytes: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();
const splitStateSchema = storageStateSchema.extend({
  sliceColumnBytes: z.number().int().nonnegative(),
  sliceCount: z.number().int().nonnegative(),
}).strict();
const relationStatsSchema = z.object({
  inserted: z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
  relation: z.string().min(1),
  updated: z.string().regex(/^(?:0|[1-9][0-9]*)$/u),
}).strict();

const ids = Object.freeze({
  draft: '01990000-0000-7000-8000-000000000103',
  packageRecord: '01990000-0000-7000-8000-000000000101',
  profile: '01990000-0000-7000-8000-000000000100',
  workItem: '01990000-0000-7000-8000-000000000102',
});
const publisherId = `pub_v1_${'d'.repeat(32)}`;
const scratchRelation = 'workshop_draft_full_write_benchmark';
const maximumSplitWalBytes = 512 * 1_024;
const maximumSplitStatWalBytes = 512 * 1_024;
const maximumSplitRelationGrowthBytes = 512 * 1_024;
const maximumSliceColumnBytes = 2 * 1_024;
const minimumFullRewriteWalBytes = 8 * 1_024 * 1_024;
const minimumFullRewriteStatWalBytes = 7 * 1_024 * 1_024;
const minimumFullRewriteRelationGrowthBytes = 4 * 1_024 * 1_024;
const minimumWalReductionRatio = 16;
const minimumLargeDraftColumnBytes = 7_500_000;
const maximumDraftPayloadBytes = 8 * 1_024 * 1_024;

function safeNumber(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${label} is outside the JavaScript safe integer range`);
  }
  return parsed;
}

async function readLsn(
  port: DraftStoragePostgres17Port,
  label: string,
): Promise<string> {
  const rows = await port.queryJsonRows(
    `select pg_current_wal_insert_lsn()::text as lsn`,
    label,
  );
  return lsnSchema.parse(rows[0]).lsn;
}

async function readWalDelta(
  port: DraftStoragePostgres17Port,
  beforeLsn: string,
  label: string,
): Promise<number> {
  const rows = await port.queryJsonRows(
    `
select pg_wal_lsn_diff(
  pg_current_wal_insert_lsn(),
  '${beforeLsn}'::pg_lsn
)::text as bytes
`,
    label,
  );
  return safeNumber(walDeltaSchema.parse(rows[0]).bytes, label);
}

async function readWalStats(
  port: DraftStoragePostgres17Port,
  label: string,
): Promise<Readonly<{
  walBytes: number;
  walFpi: number;
  walRecords: number;
}>> {
  const rows = await port.queryJsonRows(
    `
select
  wal_bytes::text as "walBytes",
  wal_fpi::text as "walFpi",
  wal_records::text as "walRecords"
from pg_stat_wal
`,
    label,
  );
  const row = walStatsSchema.parse(rows[0]);
  return {
    walBytes: Math.ceil(Number(row.walBytes)),
    walFpi: safeNumber(row.walFpi, `${label} full-page image count`),
    walRecords: safeNumber(row.walRecords, `${label} record count`),
  };
}

async function waitForWalStats(
  port: DraftStoragePostgres17Port,
  minimumBytes: number,
  label: string,
): Promise<Awaited<ReturnType<typeof readWalStats>>> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await port.execute('select pg_stat_clear_snapshot();', `${label} snapshot clear`);
    const stats = await readWalStats(port, `${label} statistics`);
    if (stats.walBytes >= minimumBytes && stats.walRecords > 0) return stats;
    await new Promise<void>((resolveDelay) => {
      setTimeout(resolveDelay, 100);
    });
  }
  throw new Error(`${label} statistics did not flush before the deadline`);
}

async function resetStatistics(
  port: DraftStoragePostgres17Port,
  label: string,
): Promise<void> {
  await port.execute(
    `
checkpoint;
select pg_stat_reset();
select pg_stat_reset_shared('wal');
`,
    label,
  );
}

async function readStorageState(
  port: DraftStoragePostgres17Port,
  relation: string,
  draftTable: string,
  label: string,
): Promise<z.infer<typeof storageStateSchema>> {
  const rows = await port.queryJsonRows(
    `
select
  pg_column_size(content_envelope)::int as "columnBytes",
  payload_bytes::int as "payloadBytes",
  pg_total_relation_size('${relation}'::regclass)::text as "relationBytes"
from ${draftTable}
where draft_id = '${ids.draft}'::uuid
`,
    label,
  );
  return storageStateSchema.parse(rows[0]);
}

async function readSplitState(
  port: DraftStoragePostgres17Port,
  label: string,
): Promise<z.infer<typeof splitStateSchema>> {
  const rows = await port.queryJsonRows(
    `
select
  pg_column_size(draft.content_envelope)::int as "columnBytes",
  draft.payload_bytes::int as "payloadBytes",
  (
    pg_total_relation_size('workshop_authoring_drafts'::regclass)
    + pg_total_relation_size('workshop_authoring_draft_slices'::regclass)
  )::text as "relationBytes",
  coalesce(max(pg_column_size(slice.value_envelope)), 0)::int
    as "sliceColumnBytes",
  count(slice.draft_id)::int as "sliceCount"
from workshop_authoring_drafts draft
left join workshop_authoring_draft_slices slice
  on slice.draft_id = draft.draft_id
where draft.draft_id = '${ids.draft}'::uuid
group by draft.draft_id
`,
    label,
  );
  return splitStateSchema.parse(rows[0]);
}

async function readRelationStats(
  port: DraftStoragePostgres17Port,
  relations: readonly string[],
  label: string,
): Promise<ReadonlyMap<string, Readonly<{
  inserted: number;
  updated: number;
}>>> {
  const rows = await port.queryJsonRows(
    `
select
  relname as relation,
  n_tup_ins::text as inserted,
  n_tup_upd::text as updated
from pg_stat_all_tables
where schemaname = 'public'
  and relname = any(array[${relations.map((name) => `'${name}'`).join(', ')}])
order by relname
`,
    label,
  );
  return new Map(rows.map((rawRow) => {
    const row = relationStatsSchema.parse(rawRow);
    return [row.relation, {
      inserted: safeNumber(row.inserted, `${row.relation} inserts`),
      updated: safeNumber(row.updated, `${row.relation} updates`),
    }];
  }));
}

async function waitForRelationStats(
  port: DraftStoragePostgres17Port,
  relations: readonly string[],
  expectedWriteCount: number,
  label: string,
): Promise<Awaited<ReturnType<typeof readRelationStats>>> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await port.execute('select pg_stat_clear_snapshot();', `${label} snapshot clear`);
    const stats = await readRelationStats(port, relations, `${label} statistics`);
    const writeCount = [...stats.values()].reduce(
      (total, state) => total + state.inserted + state.updated,
      0,
    );
    if (writeCount >= expectedWriteCount) return stats;
    await new Promise<void>((resolveDelay) => {
      setTimeout(resolveDelay, 100);
    });
  }
  throw new Error(`${label} relation statistics did not flush before the deadline`);
}

async function installFixtures(port: DraftStoragePostgres17Port): Promise<void> {
  await port.execute(
    `
begin;
insert into workshop_publisher_profiles (
  profile_id, discord_subject_key, publisher_id,
  last_known_username, last_known_display_name
) values (
  '${ids.profile}'::uuid,
  'dsk_v1_${'d'.repeat(64)}',
  '${publisherId}',
  'draft_budget',
  'Draft Budget'
);

insert into workshop_profile_usage (profile_id)
values ('${ids.profile}'::uuid);

insert into workshop_packages (
  package_record_id, type, slug, owner_profile_id, publisher_id,
  created_by_profile_id
) values (
  '${ids.packageRecord}'::uuid,
  'mod',
  'pg17_draft_budget',
  '${ids.profile}'::uuid,
  '${publisherId}',
  '${ids.profile}'::uuid
);

insert into workshop_package_version_workflows (
  work_item_id, package_record_id, creation_request_id,
  creation_command_hash, created_by_profile_id
) values (
  '${ids.workItem}'::uuid,
  '${ids.packageRecord}'::uuid,
  '${ids.workItem}'::uuid,
  '${'a'.repeat(64)}',
  '${ids.profile}'::uuid
);

with payload as (
  select jsonb_build_object(
    'schemaVersion', 1,
    'data', jsonb_build_object(
      'version', '1.0.0',
      'displayName', 'Draft Budget',
      'summary', 'before',
      'dependencies', '{}'::jsonb,
      'conflicts', '{}'::jsonb,
      'entries', '{}'::jsonb,
      'ordering', jsonb_build_object(
        'worldbookOrder', '[]'::jsonb,
        'regexOrder', '[]'::jsonb,
        'styleOrder', '[]'::jsonb
      ),
      'readme', (
        select string_agg(md5(ordinal::text), '' order by ordinal)
        from generate_series(1, 250000) as series(ordinal)
      ),
      'styles', '{}'::jsonb,
      'assets', '{}'::jsonb
    )
  ) as envelope
)
insert into workshop_authoring_drafts (
  draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
  base_content_hash, base_payload_bytes,
  created_by_profile_id, updated_by_profile_id
)
select
  '${ids.draft}'::uuid,
  '${ids.workItem}'::uuid,
  envelope,
  '${'a'.repeat(64)}',
  octet_length(envelope::text),
  '${'a'.repeat(64)}',
  octet_length(envelope::text),
  '${ids.profile}'::uuid,
  '${ids.profile}'::uuid
from payload;

insert into workshop_unpublished_quota_allocations (
  package_record_id, work_item_id, content_owner_profile_id, content_bytes
)
select
  '${ids.packageRecord}'::uuid,
  '${ids.workItem}'::uuid,
  '${ids.profile}'::uuid,
  draft.payload_bytes
from workshop_authoring_drafts as draft
where draft.draft_id = '${ids.draft}'::uuid;

create table ${scratchRelation}
  (like workshop_authoring_drafts including all);
insert into ${scratchRelation}
select * from workshop_authoring_drafts
where draft_id = '${ids.draft}'::uuid;
commit;
`,
    'Draft storage PostgreSQL 17 fixture installation',
  );
}

async function measureFullRewrite(
  port: DraftStoragePostgres17Port,
): Promise<Readonly<{
  columnBytes: number;
  payloadBytes: number;
  relationGrowthBytes: number;
  rowWrites: Readonly<{ inserted: number; updated: number }>;
  wal: Awaited<ReturnType<typeof readWalStats>>;
  walLsnBytes: number;
}>> {
  const before = await readStorageState(
    port,
    scratchRelation,
    scratchRelation,
    'Full Draft rewrite baseline state',
  );
  await resetStatistics(port, 'Full Draft rewrite statistics reset');
  const beforeLsn = await readLsn(port, 'Full Draft rewrite starting LSN');
  await port.execute(
    `
update ${scratchRelation}
set
  revision = revision + 1,
  content_envelope = jsonb_set(
    content_envelope,
    '{data,summary}',
    '"after"'::jsonb
  ),
  content_hash = '${'b'.repeat(64)}',
  payload_bytes = payload_bytes - 1,
  updated_at = greatest(
    updated_at + interval '1 microsecond',
    statement_timestamp()
  )
where draft_id = '${ids.draft}'::uuid;
`,
    'Full Draft rewrite baseline mutation',
  );
  const walLsnBytes = await readWalDelta(
    port,
    beforeLsn,
    'Full Draft rewrite WAL LSN delta',
  );
  const wal = await waitForWalStats(
    port,
    1,
    'Full Draft rewrite WAL',
  );
  const rowStats = await waitForRelationStats(
    port,
    [scratchRelation],
    1,
    'Full Draft rewrite rows',
  );
  const after = await readStorageState(
    port,
    scratchRelation,
    scratchRelation,
    'Full Draft rewrite final state',
  );
  const rowWrites = rowStats.get(scratchRelation);
  if (!rowWrites || rowWrites.updated !== 1 || rowWrites.inserted !== 0) {
    throw new Error('Full Draft rewrite did not update exactly one logical row');
  }
  return {
    columnBytes: before.columnBytes,
    payloadBytes: before.payloadBytes,
    relationGrowthBytes:
      safeNumber(after.relationBytes, 'Full Draft final relation bytes')
      - safeNumber(before.relationBytes, 'Full Draft initial relation bytes'),
    rowWrites,
    wal,
    walLsnBytes,
  };
}

async function measureSplitWrite(
  port: DraftStoragePostgres17Port,
): Promise<Readonly<{
  baseColumnBytesAfter: number;
  baseColumnBytesBefore: number;
  relationGrowthBytes: number;
  rowWrites: Readonly<{
    draftInserted: number;
    draftUpdated: number;
    sliceInserted: number;
    sliceUpdated: number;
  }>;
  sliceColumnBytes: number;
  wal: Awaited<ReturnType<typeof readWalStats>>;
  walLsnBytes: number;
}>> {
  const before = await readSplitState(port, 'Split Draft baseline state');
  await resetStatistics(port, 'Split Draft statistics reset');
  const beforeLsn = await readLsn(port, 'Split Draft starting LSN');
  await port.execute(
    `
begin;
update workshop_authoring_drafts
set
  revision = revision + 1,
  content_hash = '${'c'.repeat(64)}',
  payload_bytes = payload_bytes - 1,
  updated_at = greatest(
    updated_at + interval '1 microsecond',
    statement_timestamp()
  )
where draft_id = '${ids.draft}'::uuid
  and revision = 0;

update workshop_unpublished_quota_allocations as allocation
set
  content_bytes = draft.payload_bytes,
  updated_at = greatest(
    allocation.updated_at + interval '1 microsecond',
    statement_timestamp()
  )
from workshop_authoring_drafts as draft
where allocation.package_record_id = '${ids.packageRecord}'::uuid
  and draft.draft_id = '${ids.draft}'::uuid
  and draft.revision = 1;

insert into workshop_authoring_draft_slices (
  draft_id, draft_revision, kind, item_key,
  value_envelope, value_hash, value_bytes, updated_at
)
select
  draft.draft_id,
  draft.revision,
  'basic',
  '',
  '{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.0.0","displayName":"Draft Budget","summary":"after"}}}'::jsonb,
  '${'d'.repeat(64)}',
  120,
  draft.updated_at
from workshop_authoring_drafts draft
where draft.draft_id = '${ids.draft}'::uuid
  and draft.revision = 1;
commit;
`,
    'Split Draft mutation',
  );
  const walLsnBytes = await readWalDelta(
    port,
    beforeLsn,
    'Split Draft WAL LSN delta',
  );
  const wal = await waitForWalStats(port, 1, 'Split Draft WAL');
  const rowStats = await waitForRelationStats(
    port,
    ['workshop_authoring_drafts', 'workshop_authoring_draft_slices'],
    2,
    'Split Draft rows',
  );
  const after = await readSplitState(port, 'Split Draft final state');
  const draftRows = rowStats.get('workshop_authoring_drafts');
  const sliceRows = rowStats.get('workshop_authoring_draft_slices');
  if (
    !draftRows
    || !sliceRows
    || draftRows.updated !== 1
    || draftRows.inserted !== 0
    || sliceRows.inserted !== 1
    || sliceRows.updated !== 0
  ) {
    throw new Error('Split Draft write exceeded its two-row logical write budget');
  }
  return {
    baseColumnBytesAfter: after.columnBytes,
    baseColumnBytesBefore: before.columnBytes,
    relationGrowthBytes:
      safeNumber(after.relationBytes, 'Split Draft final relation bytes')
      - safeNumber(before.relationBytes, 'Split Draft initial relation bytes'),
    rowWrites: {
      draftInserted: draftRows.inserted,
      draftUpdated: draftRows.updated,
      sliceInserted: sliceRows.inserted,
      sliceUpdated: sliceRows.updated,
    },
    sliceColumnBytes: after.sliceColumnBytes,
    wal,
    walLsnBytes,
  };
}

async function cleanupFixtures(port: DraftStoragePostgres17Port): Promise<void> {
  await port.execute(
    `
begin;
drop table if exists ${scratchRelation};
delete from workshop_packages
where package_record_id = '${ids.packageRecord}'::uuid;
commit;
`,
    'Draft storage PostgreSQL 17 fixture cleanup',
  );
}

export async function verifyDraftStoragePostgres17(
  sqlPort: Postgres17SqlPort,
  database: string,
) {
  const port: DraftStoragePostgres17Port = Object.freeze({
    execute: (sql, label) => sqlPort.execute(database, sql, label),
    queryJsonRows: (query, label) =>
      sqlPort.queryJsonRows(database, query, label),
  });
  await installFixtures(port);
  let fullRewrite: Awaited<ReturnType<typeof measureFullRewrite>> | undefined;
  let splitWrite: Awaited<ReturnType<typeof measureSplitWrite>> | undefined;
  try {
    fullRewrite = await measureFullRewrite(port);
    splitWrite = await measureSplitWrite(port);
  } finally {
    await cleanupFixtures(port);
  }

  if (fullRewrite.columnBytes < minimumLargeDraftColumnBytes) {
    throw new Error(
      `Draft WAL fixture is ${fullRewrite.columnBytes} bytes, below the near-quota budget`,
    );
  }
  if (fullRewrite.payloadBytes > maximumDraftPayloadBytes) {
    throw new Error(
      `Draft WAL fixture is ${fullRewrite.payloadBytes} logical bytes, above the Draft quota`,
    );
  }
  if (fullRewrite.walLsnBytes < minimumFullRewriteWalBytes) {
    throw new Error(
      `Full Draft rewrite emitted only ${fullRewrite.walLsnBytes} WAL bytes`,
    );
  }
  if (fullRewrite.wal.walBytes < minimumFullRewriteStatWalBytes) {
    throw new Error(
      `pg_stat_wal recorded only ${fullRewrite.wal.walBytes} bytes for the full Draft rewrite`,
    );
  }
  if (fullRewrite.relationGrowthBytes < minimumFullRewriteRelationGrowthBytes) {
    throw new Error(
      `Full Draft rewrite grew only ${fullRewrite.relationGrowthBytes} bytes`,
    );
  }
  if (splitWrite.baseColumnBytesAfter !== splitWrite.baseColumnBytesBefore) {
    throw new Error('Split Draft write rewrote or replaced the immutable base JSONB');
  }
  if (splitWrite.walLsnBytes > maximumSplitWalBytes) {
    throw new Error(
      `Split Draft write emitted ${splitWrite.walLsnBytes} WAL bytes, budget ${maximumSplitWalBytes}`,
    );
  }
  if (splitWrite.wal.walBytes > maximumSplitStatWalBytes) {
    throw new Error(
      `pg_stat_wal recorded ${splitWrite.wal.walBytes} bytes for the split Draft write, budget ${maximumSplitStatWalBytes}`,
    );
  }
  if (splitWrite.relationGrowthBytes > maximumSplitRelationGrowthBytes) {
    throw new Error(
      `Split Draft write grew ${splitWrite.relationGrowthBytes} bytes, budget ${maximumSplitRelationGrowthBytes}`,
    );
  }
  if (splitWrite.sliceColumnBytes > maximumSliceColumnBytes) {
    throw new Error(
      `Split Draft slice is ${splitWrite.sliceColumnBytes} bytes, budget ${maximumSliceColumnBytes}`,
    );
  }
  if (splitWrite.walLsnBytes * minimumWalReductionRatio > fullRewrite.walLsnBytes) {
    throw new Error(
      `Split Draft WAL reduction is below ${minimumWalReductionRatio}x`,
    );
  }
  if (
    splitWrite.wal.walBytes * minimumWalReductionRatio
    > fullRewrite.wal.walBytes
  ) {
    throw new Error(
      `Split Draft pg_stat_wal reduction is below ${minimumWalReductionRatio}x`,
    );
  }

  return Object.freeze({
    fixture: {
      baseColumnBytes: fullRewrite.columnBytes,
      basePayloadBytes: fullRewrite.payloadBytes,
      generatedTextBytes: 8_000_000,
      postgresFunctions: [
        'pg_column_size',
        'pg_current_wal_insert_lsn',
        'pg_stat_wal',
        'pg_total_relation_size',
        'pg_wal_lsn_diff',
      ],
    },
    fullRewrite,
    splitWrite,
    budgets: {
      maximumSplitRelationGrowthBytes,
      maximumSplitStatWalBytes,
      maximumSplitWalBytes,
      maximumSliceColumnBytes,
      minimumFullRewriteRelationGrowthBytes,
      minimumFullRewriteStatWalBytes,
      minimumFullRewriteWalBytes,
      minimumWalReductionRatio,
      logicalRowWritesPerSave: 2,
    },
    walReductionRatio: Math.floor(
      fullRewrite.walLsnBytes / splitWrite.walLsnBytes,
    ),
    statWalReductionRatio: Math.floor(
      fullRewrite.wal.walBytes / splitWrite.wal.walBytes,
    ),
  });
}
