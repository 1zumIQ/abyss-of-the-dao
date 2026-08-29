import { z } from 'zod';

import type { Postgres17SqlPort } from './local-postgres17';

const winnerLineSchema = z.string().regex(/^[1-9][0-9]*:[01]$/u);
const claimSchema = z.object({
  claimToken: z.string().uuid(),
}).strict();
const draftBaseIdentitySchema = z.object({
  baseContentHash: z.string().regex(/^[0-9a-f]{64}$/u),
  basePayloadBytes: z.number().int().nonnegative(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/u),
  payloadBytes: z.number().int().nonnegative(),
}).strict();
const invariantStateSchema = z.object({
  activeAdminCount: z.number().int().nonnegative(),
  draftRevision: z.number().int().nonnegative(),
  draftSliceCount: z.number().int().nonnegative(),
  draftSliceRevision: z.number().int().nonnegative(),
  quotaIntentReservedBytes: z.number().int().nonnegative(),
  quotaReservedBytes: z.number().int().nonnegative(),
  registryAttemptCount: z.number().int().nonnegative(),
  registryClaimToken: z.string().uuid(),
  registryStatus: z.string(),
  revokedAdminCount: z.number().int().nonnegative(),
}).strict();
const creationIntentHardDeleteStateSchema = z.object({
  activeIntentCount: z.number().int().nonnegative(),
  intentCount: z.number().int().nonnegative(),
  packageCount: z.number().int().nonnegative(),
  workflowCount: z.number().int().nonnegative(),
}).strict();

type ConcurrencyCaseEvidence = Readonly<{
  backendCount: 2;
  loserCount: 1;
  winnerCount: 1;
}>;

type CheckViolationEvidence = Readonly<{
  message: string;
  sqlState: '23514';
}>;

type DraftWriteGuardEvidence = Readonly<{
  laterTransactionSliceRejected: CheckViolationEvidence;
  mismatchedBaseInsertRejected: CheckViolationEvidence;
  omittedBaseInsertInitialized: Readonly<{
    baseContentHashMatches: true;
    basePayloadBytesMatches: true;
    initialPayloadBytes: number;
  }>;
  sameTransactionCasAndSliceSucceeded: true;
}>;

type CreationIntentHardDeleteEvidence = Readonly<{
  aggregateRemoved: true;
  intentRetained: true;
  resultAddressCleared: true;
}>;

const ids = Object.freeze({
  adminA: '01990000-0000-7000-8000-000000000001',
  adminB: '01990000-0000-7000-8000-000000000002',
  quotaOwner: '01990000-0000-7000-8000-000000000003',
  adminAGrant: '01990000-0000-7000-8000-000000000011',
  adminBGrant: '01990000-0000-7000-8000-000000000012',
  packageRecord: '01990000-0000-7000-8000-000000000021',
  workItem: '01990000-0000-7000-8000-000000000022',
  draft: '01990000-0000-7000-8000-000000000023',
  omittedBasePackage: '01990000-0000-7000-8000-000000000024',
  omittedBaseWorkItem: '01990000-0000-7000-8000-000000000025',
  omittedBaseDraft: '01990000-0000-7000-8000-000000000026',
  omittedBaseRequest: '01990000-0000-7000-8000-000000000061',
  mismatchedBasePackage: '01990000-0000-7000-8000-000000000027',
  mismatchedBaseWorkItem: '01990000-0000-7000-8000-000000000028',
  mismatchedBaseDraft: '01990000-0000-7000-8000-000000000029',
  registryRequest: '01990000-0000-7000-8000-000000000031',
  initialClaimA: '01990000-0000-7000-8000-000000000041',
  initialClaimB: '01990000-0000-7000-8000-000000000042',
  takeoverClaimA: '01990000-0000-7000-8000-000000000043',
  takeoverClaimB: '01990000-0000-7000-8000-000000000044',
});
const quotaReservationBytes = 80 * 1_024 * 1_024;
const quotaPublisherId = `pub_v1_${'c'.repeat(32)}`;
const draftBaseIdentityGuardMessage =
  'Workshop Draft base identity must equal its initial content identity';
const draftSliceParentCasGuardMessage =
  'Workshop Draft slices require a parent CAS in the current transaction';

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function parseConcurrentWinner(
  results: readonly Awaited<ReturnType<Postgres17SqlPort['execute']>>[],
  label: string,
): ConcurrencyCaseEvidence {
  if (results.length !== 2) {
    throw new Error(`${label} did not run exactly two database sessions`);
  }
  const parsed = results.map(({ stdout }) => {
    const nonempty = stdout.split('\n').filter((line) => line.length > 0);
    if (nonempty.length !== 1) {
      throw new Error(`${label} returned an unexpected psql result`);
    }
    const line = winnerLineSchema.parse(nonempty[0]);
    const [backendPid, result] = line.split(':');
    return {
      backendPid: Number(backendPid),
      result: Number(result),
    };
  });
  if (
    new Set(parsed.map(({ backendPid }) => backendPid)).size !== 2
    || parsed.filter(({ result }) => result === 1).length !== 1
    || parsed.filter(({ result }) => result === 0).length !== 1
  ) {
    throw new Error(`${label} did not produce one winner across two backends`);
  }
  return {
    backendCount: 2,
    loserCount: 1,
    winnerCount: 1,
  };
}

async function runConcurrentSql(
  port: Postgres17SqlPort,
  database: string,
  label: string,
  statements: readonly [string, string],
): Promise<ConcurrencyCaseEvidence> {
  const results = await Promise.all(statements.map((sql, index) =>
    port.execute(database, sql, `${label} session ${index + 1}`)));
  return parseConcurrentWinner(results, label);
}

async function expectCheckViolation(
  port: Postgres17SqlPort,
  database: string,
  sql: string,
  expectedMessage: string,
  label: string,
): Promise<CheckViolationEvidence> {
  try {
    await port.execute(
      database,
      `\\set VERBOSITY verbose\n${sql}`,
      label,
    );
  } catch (error) {
    if (
      !(error instanceof Error)
      || !/ERROR:\s+23514:/u.test(error.message)
      || !error.message.includes(expectedMessage)
    ) {
      throw new Error(
        `${label} failed for a reason other than the expected database guard`,
        { cause: error },
      );
    }
    return {
      message: expectedMessage,
      sqlState: '23514',
    };
  }
  throw new Error(`${label} unexpectedly succeeded`);
}

function draftCasSql(contentHash: string, winner: string): string {
  return `
begin;
with delay as materialized (
  select pg_sleep(0.15)
)
update workshop_authoring_drafts
set content_hash = ${sqlLiteral(contentHash)},
    payload_bytes = 45,
    revision = revision + 1,
    updated_by_profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid,
    updated_at = greatest(updated_at + interval '1 microsecond', statement_timestamp())
from delay
where draft_id = ${sqlLiteral(ids.draft)}::uuid
  and revision = 0;

update workshop_unpublished_quota_allocations as allocation
set content_bytes = 45,
    updated_at = greatest(allocation.updated_at + interval '1 microsecond', statement_timestamp())
where allocation.package_record_id = ${sqlLiteral(ids.packageRecord)}::uuid
  and allocation.work_item_id = ${sqlLiteral(ids.workItem)}::uuid
  and exists (
    select 1
    from workshop_authoring_drafts as draft
    where draft.draft_id = ${sqlLiteral(ids.draft)}::uuid
      and draft.revision = 1
      and draft.content_hash = ${sqlLiteral(contentHash)}
  );

with sliced as (
  insert into workshop_authoring_draft_slices (
    draft_id, draft_revision, kind, item_key,
    value_envelope, value_hash, value_bytes, updated_at
  )
  select
    draft.draft_id,
    draft.revision,
    'basic',
    '',
    jsonb_build_object(
      'schemaVersion', 1,
      'data', jsonb_build_object(
        'present', true,
        'value', jsonb_build_object(
          'version', '1.0.0',
          'displayName', 'PG17 CAS',
          'summary', ${sqlLiteral(winner)}
        )
      )
    ),
    ${sqlLiteral(contentHash)},
    128,
    draft.updated_at
  from workshop_authoring_drafts draft
  where draft.draft_id = ${sqlLiteral(ids.draft)}::uuid
    and draft.revision = 1
    and draft.content_hash = ${sqlLiteral(contentHash)}
  returning 1
)
select pg_backend_pid()::text || ':' || count(*)::text from sliced;
commit;
`;
}

function quotaReservationSql(): string {
  return `
begin;
with delay as materialized (
  select pg_sleep(0.15)
), changed as (
  update workshop_profile_usage
  set private_blob_reserved_bytes =
        private_blob_reserved_bytes + ${quotaReservationBytes},
      updated_at = greatest(updated_at + interval '1 microsecond', statement_timestamp())
  from delay
  where profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid
    and unpublished_private_blob_bytes + private_blob_reserved_bytes
      + ${quotaReservationBytes} <= 134217728
  returning 1
), inserted as (
  insert into workshop_image_upload_intents (
    upload_intent_id, client_request_id, owner_profile_id,
    package_record_id, draft_id, environment,
    declared_byte_length, declared_media_type, reserved_bytes,
    private_object_id, upload_deadline_at
  )
  select
    format('01990000-0000-7000-8000-00000000100%s', ordinal)::uuid,
    format('01990000-0000-7000-8000-00000000200%s', ordinal)::uuid,
    ${sqlLiteral(ids.quotaOwner)}::uuid,
    ${sqlLiteral(ids.packageRecord)}::uuid,
    ${sqlLiteral(ids.draft)}::uuid,
    'preview',
    8388608,
    'image/png',
    16777216,
    format('01990000-0000-7000-8000-00000000300%s', ordinal)::uuid,
    now() + interval '3 minutes'
  from changed
  cross join generate_series(0, 4) as series(ordinal)
  returning 1
)
select pg_backend_pid()::text || ':' || count(*)::text from changed;
commit;
`;
}

function lastAdminSql(roleGrantId: string): string {
  return `
begin;
lock table public.workshop_role_grants in share row exclusive mode;
do $block$ begin perform pg_sleep(0.15); end $block$;
with changed as (
  update workshop_role_grants
  set revoked_at = statement_timestamp(),
      revoked_by_profile_id = ${sqlLiteral(ids.adminA)}::uuid
  where role_grant_id = ${sqlLiteral(roleGrantId)}::uuid
    and revoked_at is null
    and (
      select count(*)
      from workshop_role_grants as grant_row
      join workshop_publisher_profiles as profile
        on profile.profile_id = grant_row.profile_id
      where grant_row.role = 'admin'
        and grant_row.revoked_at is null
        and profile.status = 'active'
    ) > 1
  returning 1
)
select pg_backend_pid()::text || ':' || count(*)::text from changed;
commit;
`;
}

function registryClaimSql(claimToken: string, claimedBy: string): string {
  return `
begin;
do $block$ begin
  perform pg_advisory_xact_lock(
    hashtextextended('daoyuan.workshop.registry:preview', 0)
  );
  perform pg_sleep(0.15);
end $block$;
with pending as (
  select request_id
  from workshop_registry_publication_requests
  where environment = 'preview'
    and trust_domain = 'preview'
    and status = 'pending'
  order by queue_ordinal, request_id
  limit 1
  for update
), changed as (
  update workshop_registry_publication_requests as request
  set status = 'running',
      allocated_generation = nextval('workshop_registry_generation_seq'),
      attempt_count = request.attempt_count + 1,
      claim_token = ${sqlLiteral(claimToken)}::uuid,
      claimed_by = ${sqlLiteral(claimedBy)},
      lease_expires_at = statement_timestamp() + interval '250 milliseconds',
      updated_at = greatest(
        request.updated_at + interval '1 microsecond',
        statement_timestamp()
      )
  from pending
  where request.request_id = pending.request_id
    and request.status = 'pending'
  returning 1
)
select pg_backend_pid()::text || ':' || count(*)::text from changed;
commit;
`;
}

function registryTakeoverSql(claimToken: string, claimedBy: string): string {
  return `
begin;
do $block$ begin
  perform pg_advisory_xact_lock(
    hashtextextended('daoyuan.workshop.registry:preview', 0)
  );
  perform pg_sleep(0.15);
end $block$;
with running as (
  select request_id
  from workshop_registry_publication_requests
  where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
    and status = 'running'
    and lease_expires_at <= statement_timestamp()
  for update
), changed as (
  update workshop_registry_publication_requests as request
  set attempt_count = request.attempt_count + 1,
      claim_token = ${sqlLiteral(claimToken)}::uuid,
      claimed_by = ${sqlLiteral(claimedBy)},
      lease_expires_at = statement_timestamp() + interval '60 seconds',
      updated_at = greatest(
        request.updated_at + interval '1 microsecond',
        statement_timestamp()
      )
  from running
  where request.request_id = running.request_id
    and request.status = 'running'
    and request.lease_expires_at <= statement_timestamp()
  returning 1
)
select pg_backend_pid()::text || ':' || count(*)::text from changed;
commit;
`;
}

async function installConcurrencyFixtures(
  port: Postgres17SqlPort,
  database: string,
): Promise<void> {
  const adminAPublisher = `pub_v1_${'a'.repeat(32)}`;
  const adminBPublisher = `pub_v1_${'b'.repeat(32)}`;
  await port.execute(
    database,
    `
insert into workshop_publisher_profiles (
  profile_id, discord_subject_key, publisher_id,
  last_known_username, last_known_display_name
) values
  (
    ${sqlLiteral(ids.adminA)}::uuid,
    ${sqlLiteral(`dsk_v1_${'a'.repeat(64)}`)},
    ${sqlLiteral(adminAPublisher)},
    'admin_a', 'Admin A'
  ),
  (
    ${sqlLiteral(ids.adminB)}::uuid,
    ${sqlLiteral(`dsk_v1_${'b'.repeat(64)}`)},
    ${sqlLiteral(adminBPublisher)},
    'admin_b', 'Admin B'
  ),
  (
    ${sqlLiteral(ids.quotaOwner)}::uuid,
    ${sqlLiteral(`dsk_v1_${'c'.repeat(64)}`)},
    ${sqlLiteral(quotaPublisherId)},
    'quota_owner', 'Quota Owner'
  );

insert into workshop_profile_usage (profile_id)
values (${sqlLiteral(ids.quotaOwner)}::uuid);

insert into workshop_role_grants (
  role_grant_id, profile_id, role, grant_source, granted_by_profile_id
) values
  (
    ${sqlLiteral(ids.adminAGrant)}::uuid,
    ${sqlLiteral(ids.adminA)}::uuid,
    'admin', 'bootstrap', null
  ),
  (
    ${sqlLiteral(ids.adminBGrant)}::uuid,
    ${sqlLiteral(ids.adminB)}::uuid,
    'admin', 'admin', ${sqlLiteral(ids.adminA)}::uuid
  );

begin;
insert into workshop_packages (
  package_record_id, type, slug, owner_profile_id, publisher_id,
  created_by_profile_id
) values (
  ${sqlLiteral(ids.packageRecord)}::uuid,
  'mod',
  'pg17_concurrency',
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(quotaPublisherId)},
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_package_version_workflows (
  work_item_id, package_record_id, created_by_profile_id
) values (
  ${sqlLiteral(ids.workItem)}::uuid,
  ${sqlLiteral(ids.packageRecord)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_authoring_drafts (
  draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
  base_content_hash, base_payload_bytes,
  created_by_profile_id, updated_by_profile_id
) values (
  ${sqlLiteral(ids.draft)}::uuid,
  ${sqlLiteral(ids.workItem)}::uuid,
  '{"schemaVersion":1,"data":{}}'::jsonb,
  ${sqlLiteral('c'.repeat(64))},
  29,
  ${sqlLiteral('c'.repeat(64))},
  29,
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_unpublished_quota_allocations (
  package_record_id, work_item_id, content_owner_profile_id, content_bytes
) values (
  ${sqlLiteral(ids.packageRecord)}::uuid,
  ${sqlLiteral(ids.workItem)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  29
);
commit;

insert into workshop_registry_publication_requests (
  request_id, environment, trust_domain, kind, idempotency_key,
  source_changed_at, source_envelope, source_hash
) values (
  ${sqlLiteral(ids.registryRequest)}::uuid,
  'preview',
  'preview',
  'snapshot_renewal',
  'pg17:concurrent-renewal',
  statement_timestamp(),
  jsonb_build_object(
    'schemaVersion', 1,
    'data', jsonb_build_object(
      'kind', 'snapshot_renewal',
      'indexIdentity', jsonb_build_object(
        'sha256', ${sqlLiteral('d'.repeat(64))},
        'byteLength', 4096
      )
    )
  ),
  ${sqlLiteral('d'.repeat(64))}
);
`,
    'PostgreSQL 17 concurrency fixture installation',
  );
}

async function verifyOmittedDraftBaseInitialization(
  port: Postgres17SqlPort,
  database: string,
): Promise<Readonly<{
  baseContentHashMatches: true;
  basePayloadBytesMatches: true;
  initialPayloadBytes: number;
}>> {
  await port.execute(
    database,
    `
begin;
insert into workshop_packages (
  package_record_id, type, slug, owner_profile_id, publisher_id,
  created_by_profile_id
) values (
  ${sqlLiteral(ids.omittedBasePackage)}::uuid,
  'mod',
  'pg17_omitted_draft_base',
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(quotaPublisherId)},
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_package_version_workflows (
  work_item_id, package_record_id, created_by_profile_id
) values (
  ${sqlLiteral(ids.omittedBaseWorkItem)}::uuid,
  ${sqlLiteral(ids.omittedBasePackage)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_authoring_drafts (
  draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
  created_by_profile_id, updated_by_profile_id
) values (
  ${sqlLiteral(ids.omittedBaseDraft)}::uuid,
  ${sqlLiteral(ids.omittedBaseWorkItem)}::uuid,
  '{"schemaVersion":1,"data":{}}'::jsonb,
  ${sqlLiteral('1'.repeat(64))},
  29,
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_package_creation_intents (
  created_by_profile_id, client_request_id, command_hash,
  package_record_id, work_item_id
) values (
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(ids.omittedBaseRequest)}::uuid,
  ${sqlLiteral('7'.repeat(64))},
  ${sqlLiteral(ids.omittedBasePackage)}::uuid,
  ${sqlLiteral(ids.omittedBaseWorkItem)}::uuid
);

insert into workshop_unpublished_quota_allocations (
  package_record_id, work_item_id, content_owner_profile_id, content_bytes
) values (
  ${sqlLiteral(ids.omittedBasePackage)}::uuid,
  ${sqlLiteral(ids.omittedBaseWorkItem)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  29
);
commit;
`,
    'Omitted Draft base identity initialization',
  );
  const rows = await port.queryJsonRows(
    database,
    `
select
  content_hash as "contentHash",
  payload_bytes::int as "payloadBytes",
  base_content_hash as "baseContentHash",
  base_payload_bytes::int as "basePayloadBytes"
from workshop_authoring_drafts
where draft_id = ${sqlLiteral(ids.omittedBaseDraft)}::uuid
`,
    'Initialized Draft base identity query',
  );
  const identity = draftBaseIdentitySchema.parse(rows[0]);
  if (
    identity.baseContentHash !== identity.contentHash
    || identity.basePayloadBytes !== identity.payloadBytes
  ) {
    throw new Error(
      'Omitted Draft base columns did not initialize from the initial content identity',
    );
  }
  return {
    baseContentHashMatches: true,
    basePayloadBytesMatches: true,
    initialPayloadBytes: identity.payloadBytes,
  };
}

function verifyMismatchedDraftBaseRejected(
  port: Postgres17SqlPort,
  database: string,
): Promise<CheckViolationEvidence> {
  return expectCheckViolation(
    port,
    database,
    `
begin;
insert into workshop_packages (
  package_record_id, type, slug, owner_profile_id, publisher_id,
  created_by_profile_id
) values (
  ${sqlLiteral(ids.mismatchedBasePackage)}::uuid,
  'mod',
  'pg17_mismatched_draft_base',
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(quotaPublisherId)},
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_package_version_workflows (
  work_item_id, package_record_id, created_by_profile_id
) values (
  ${sqlLiteral(ids.mismatchedBaseWorkItem)}::uuid,
  ${sqlLiteral(ids.mismatchedBasePackage)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);

insert into workshop_authoring_drafts (
  draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
  base_content_hash, base_payload_bytes,
  created_by_profile_id, updated_by_profile_id
) values (
  ${sqlLiteral(ids.mismatchedBaseDraft)}::uuid,
  ${sqlLiteral(ids.mismatchedBaseWorkItem)}::uuid,
  '{"schemaVersion":1,"data":{}}'::jsonb,
  ${sqlLiteral('2'.repeat(64))},
  29,
  ${sqlLiteral('3'.repeat(64))},
  30,
  ${sqlLiteral(ids.quotaOwner)}::uuid,
  ${sqlLiteral(ids.quotaOwner)}::uuid
);
commit;
`,
    draftBaseIdentityGuardMessage,
    'Mismatched Draft base identity rejection',
  );
}

function verifyLaterTransactionDraftSliceRejected(
  port: Postgres17SqlPort,
  database: string,
): Promise<CheckViolationEvidence> {
  return expectCheckViolation(
    port,
    database,
    `
insert into workshop_authoring_draft_slices (
  draft_id, draft_revision, kind, item_key,
  value_envelope, value_hash, value_bytes, updated_at
)
select
  draft_id,
  revision,
  'relations',
  '',
  '{"schemaVersion":1,"data":{"present":true,"value":{"dependencies":{},"conflicts":{}}}}'::jsonb,
  ${sqlLiteral('9'.repeat(64))},
  96,
  updated_at
from workshop_authoring_drafts
where draft_id = ${sqlLiteral(ids.draft)}::uuid
  and revision = 1;
`,
    draftSliceParentCasGuardMessage,
    'Later-transaction Draft slice rejection',
  );
}

async function readDirectCount(
  port: Postgres17SqlPort,
  database: string,
  sql: string,
  label: string,
): Promise<number> {
  const result = await port.execute(database, sql, label);
  const lines = result.stdout.split('\n').filter((line) => line.length > 0);
  if (lines.length !== 1 || !/^(0|[1-9][0-9]*)$/u.test(lines[0]!)) {
    throw new Error(`${label} returned an invalid count`);
  }
  return Number(lines[0]);
}

async function verifyCreationIntentHardDelete(
  port: Postgres17SqlPort,
  database: string,
): Promise<CreationIntentHardDeleteEvidence> {
  await port.execute(
    database,
    `
delete from workshop_packages
where package_record_id = ${sqlLiteral(ids.omittedBasePackage)}::uuid;
`,
    'PostgreSQL 17 creation intent hard delete',
  );
  const rows = await port.queryJsonRows(
    database,
    `
select
  (
    select count(*)::int from workshop_packages
    where package_record_id = ${sqlLiteral(ids.omittedBasePackage)}::uuid
  ) as "packageCount",
  (
    select count(*)::int from workshop_package_version_workflows
    where work_item_id = ${sqlLiteral(ids.omittedBaseWorkItem)}::uuid
  ) as "workflowCount",
  (
    select count(*)::int from workshop_package_creation_intents
    where created_by_profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid
      and client_request_id = ${sqlLiteral(ids.omittedBaseRequest)}::uuid
  ) as "intentCount",
  (
    select count(*)::int from workshop_package_creation_intents
    where created_by_profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid
      and client_request_id = ${sqlLiteral(ids.omittedBaseRequest)}::uuid
      and (package_record_id is not null or work_item_id is not null)
  ) as "activeIntentCount"
`,
    'PostgreSQL 17 creation intent hard-delete state',
  );
  const state = creationIntentHardDeleteStateSchema.parse(rows[0]);
  if (
    state.packageCount !== 0
    || state.workflowCount !== 0
    || state.intentCount !== 1
    || state.activeIntentCount !== 0
  ) {
    throw new Error('PostgreSQL 17 did not retain the terminal creation intent');
  }
  return {
    aggregateRemoved: true,
    intentRetained: true,
    resultAddressCleared: true,
  };
}

export async function verifyPostgres17ConcurrentInvariants(
  port: Postgres17SqlPort,
  database: string,
): Promise<Readonly<{
  creationIntentHardDelete: CreationIntentHardDeleteEvidence;
  draftWriteGuards: DraftWriteGuardEvidence;
  draftRevisionCas: ConcurrencyCaseEvidence;
  lastActiveAdministrator: ConcurrencyCaseEvidence;
  quotaReservation: ConcurrencyCaseEvidence;
  registryInitialClaim: ConcurrencyCaseEvidence;
  registryLeaseTakeover: ConcurrencyCaseEvidence;
  staleClaimFenceUpdateCount: 0;
  finalState: z.infer<typeof invariantStateSchema>;
}>> {
  await installConcurrencyFixtures(port, database);
  const [
    omittedBaseInsertInitialized,
    mismatchedBaseInsertRejected,
  ] = await Promise.all([
    verifyOmittedDraftBaseInitialization(port, database),
    verifyMismatchedDraftBaseRejected(port, database),
  ]);
  const creationIntentHardDelete = await verifyCreationIntentHardDelete(
    port,
    database,
  );

  const [
    draftRevisionCas,
    quotaReservation,
    lastActiveAdministrator,
  ] = await Promise.all([
    runConcurrentSql(port, database, 'Draft revision CAS', [
      draftCasSql('e'.repeat(64), 'a'),
      draftCasSql('f'.repeat(64), 'b'),
    ]),
    runConcurrentSql(port, database, 'Private blob quota reservation', [
      quotaReservationSql(),
      quotaReservationSql(),
    ]),
    runConcurrentSql(port, database, 'Last active administrator preservation', [
      lastAdminSql(ids.adminAGrant),
      lastAdminSql(ids.adminBGrant),
    ]),
  ]);
  const laterTransactionSliceRejected =
    await verifyLaterTransactionDraftSliceRejected(port, database);

  const registryInitialClaim = await runConcurrentSql(
    port,
    database,
    'Registry initial claim',
    [
      registryClaimSql(ids.initialClaimA, 'pg17-initial-a'),
      registryClaimSql(ids.initialClaimB, 'pg17-initial-b'),
    ],
  );
  const initialClaimRows = await port.queryJsonRows(
    database,
    `
select claim_token::text as "claimToken"
from workshop_registry_publication_requests
where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
`,
    'Registry initial claim fence query',
  );
  const initialClaim = claimSchema.parse(initialClaimRows[0]).claimToken;

  await new Promise<void>((resolveDelay) => {
    setTimeout(resolveDelay, 350);
  });
  const registryLeaseTakeover = await runConcurrentSql(
    port,
    database,
    'Registry expired lease takeover',
    [
      registryTakeoverSql(ids.takeoverClaimA, 'pg17-takeover-a'),
      registryTakeoverSql(ids.takeoverClaimB, 'pg17-takeover-b'),
    ],
  );

  const staleClaimFenceUpdateCount = await readDirectCount(
    port,
    database,
    `
with changed as (
  update workshop_registry_publication_requests
  set lease_expires_at = statement_timestamp() + interval '60 seconds',
      updated_at = greatest(updated_at + interval '1 microsecond', statement_timestamp())
  where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
    and status = 'running'
    and claim_token = ${sqlLiteral(initialClaim)}::uuid
  returning 1
)
select count(*)::int as count from changed
`,
    'Registry stale claim fence query',
  );
  if (staleClaimFenceUpdateCount !== 0) {
    throw new Error('An expired Registry claimant mutated the replacement lease');
  }

  const finalRows = await port.queryJsonRows(
    database,
    `
select
  (
    select count(*)::int
    from workshop_role_grants as grant_row
    join workshop_publisher_profiles as profile
      on profile.profile_id = grant_row.profile_id
    where grant_row.role = 'admin'
      and grant_row.revoked_at is null
      and profile.status = 'active'
  ) as "activeAdminCount",
  (
    select count(*)::int
    from workshop_role_grants
    where role = 'admin' and revoked_at is not null
  ) as "revokedAdminCount",
  (
    select revision::int
    from workshop_authoring_drafts
    where draft_id = ${sqlLiteral(ids.draft)}::uuid
  ) as "draftRevision",
  (
    select count(*)::int
    from workshop_authoring_draft_slices
    where draft_id = ${sqlLiteral(ids.draft)}::uuid
  ) as "draftSliceCount",
  (
    select max(draft_revision)::int
    from workshop_authoring_draft_slices
    where draft_id = ${sqlLiteral(ids.draft)}::uuid
  ) as "draftSliceRevision",
  (
    select private_blob_reserved_bytes::int
    from workshop_profile_usage
    where profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid
  ) as "quotaReservedBytes",
  (
    select coalesce(sum(reserved_bytes), 0)::int
    from workshop_image_upload_intents
    where owner_profile_id = ${sqlLiteral(ids.quotaOwner)}::uuid
  ) as "quotaIntentReservedBytes",
  (
    select attempt_count::int
    from workshop_registry_publication_requests
    where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
  ) as "registryAttemptCount",
  (
    select claim_token::text
    from workshop_registry_publication_requests
    where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
  ) as "registryClaimToken",
  (
    select status::text
    from workshop_registry_publication_requests
    where request_id = ${sqlLiteral(ids.registryRequest)}::uuid
  ) as "registryStatus"
`,
    'PostgreSQL 17 concurrent invariant final-state query',
  );
  const finalState = invariantStateSchema.parse(finalRows[0]);
  if (
    finalState.activeAdminCount !== 1
    || finalState.revokedAdminCount !== 1
    || finalState.draftRevision !== 1
    || finalState.draftSliceCount !== 1
    || finalState.draftSliceRevision !== 1
    || finalState.quotaReservedBytes !== quotaReservationBytes
    || finalState.quotaIntentReservedBytes !== quotaReservationBytes
    || finalState.registryAttemptCount !== 2
    || finalState.registryStatus !== 'running'
    || !new Set<string>([ids.takeoverClaimA, ids.takeoverClaimB])
      .has(finalState.registryClaimToken)
  ) {
    throw new Error(
      'PostgreSQL 17 concurrent invariant suite produced an invalid final state',
    );
  }

  return {
    creationIntentHardDelete,
    draftWriteGuards: {
      laterTransactionSliceRejected,
      mismatchedBaseInsertRejected,
      omittedBaseInsertInitialized,
      sameTransactionCasAndSliceSucceeded: true,
    },
    draftRevisionCas,
    lastActiveAdministrator,
    quotaReservation,
    registryInitialClaim,
    registryLeaseTakeover,
    staleClaimFenceUpdateCount: 0,
    finalState,
  };
}
