import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import WebSocket from 'ws';

import { workshopRegistrySnapshotStatus } from '@/platform/database/schema';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import {
  emptyCloudflareRegistryRebuildTableNames,
  parseEmptyCloudflareRegistryRebuildArguments,
  rebuildEmptyCloudflareRegistry,
  validateEmptyCloudflareRegistryRebuildEvidence,
  type EmptyCloudflareRegistryDatabaseEvidence,
  type EmptyCloudflareRegistryStorageEvidence,
} from './empty-cloudflare-registry-rebuild';

const workshopAppRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const tableNameSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);
const countRowSchema = z.object({ count: z.string().regex(/^(0|[1-9][0-9]*)$/u) });
const tableRowSchema = z.object({ tablename: tableNameSchema });
const r2ObjectListResponseSchema = z.object({
  success: z.literal(true),
  result: z.array(z.object({ key: z.string().min(1) })).max(1),
});
const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const apiTokenSchema = z.string().min(1).max(65_536).refine(
  (value) => !value.includes('\0'),
);
const pooledPostgresUrlSchema = z.string().superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected a PostgreSQL URL' });
    return;
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol)
    || !url.username
    || !url.password
    || !url.hostname.includes('-pooler.')
    || url.pathname === '/'
    || url.hash
  ) {
    context.addIssue({ code: 'custom', message: 'Expected a pooled PostgreSQL URL' });
  }
});

const registrySummarySql = `
select
  (
    select count(*)::text
    from public.workshop_registry_publication_requests
    where status in ('pending', 'running')
  ) as "activeRegistryRows",
  (
    select (
      (select count(*) from public.workshop_registry_publication_requests where not (
        environment::text = $1
        and trust_domain::text = $1
        and kind in ('snapshot_renewal', 'card_manifests_changed')
        and status in ('failed', 'succeeded')
        and package_record_id is null
        and release_id is null
        and release_publication_id is null
        and planned_release_id is null
        and source_availability_revision is null
      ))
      + (select count(*) from public.workshop_registry_objects where not (
        environment::text = $1
        and trust_domain::text = $1
        and kind = 'index'
        and status in ('planned', 'written', 'verified')
        and release_publication_id is null
        and planned_release_id is null
      ))
      + (select count(*) from public.workshop_registry_snapshots where not (
        environment::text = $1
        and trust_domain::text = $1
        and status = any($2::public.workshop_registry_snapshot_status[])
      ))
      + (select count(*) from public.workshop_registry_heads where not (
        trust_domain::text = $1
      ))
    )::text
  ) as "invalidRegistryRows"
`;

const databaseSummaryRowSchema = z.object({
  activeRegistryRows: z.string().regex(/^(0|[1-9][0-9]*)$/u),
  invalidRegistryRows: z.string().regex(/^(0|[1-9][0-9]*)$/u),
});
const rebuildableRegistrySnapshotStatuses = Object.freeze([
  'published',
  'failed',
] as const satisfies readonly (
  typeof workshopRegistrySnapshotStatus.enumValues[number]
)[]);

async function inspectDatabase(
  client: PoolClient,
  target: 'preview' | 'production',
): Promise<EmptyCloudflareRegistryDatabaseEvidence> {
  const catalog = await client.query(`
    select tablename
    from pg_catalog.pg_tables
    where schemaname = 'public'
      and tablename like 'workshop\\_%' escape '\\'
    order by tablename
  `);
  const tableCounts = [];
  for (const rawRow of catalog.rows as readonly unknown[]) {
    const { tablename } = tableRowSchema.parse(rawRow);
    const countResult = await client.query(
      `select count(*)::text as count from public."${tablename}"`,
    );
    if (countResult.rows.length !== 1) {
      throw new Error('Workshop empty Registry rebuild evidence is invalid');
    }
    tableCounts.push(Object.freeze({
      table: tablename,
      count: countRowSchema.parse(countResult.rows[0]).count,
    }));
  }
  const summaryResult = await client.query(registrySummarySql, [
    target,
    rebuildableRegistrySnapshotStatuses,
  ]);
  if (summaryResult.rows.length !== 1) {
    throw new Error('Workshop empty Registry rebuild evidence is invalid');
  }
  const summary = databaseSummaryRowSchema.parse(summaryResult.rows[0]);
  return Object.freeze({
    tableCounts: Object.freeze(tableCounts),
    ...summary,
  });
}

async function readR2BucketObjectCount(
  accountId: string,
  apiToken: string,
  bucketName: string,
): Promise<number> {
  const endpoint = new URL(
    `/client/v4/accounts/${accountId}/r2/buckets/${bucketName}/objects`,
    'https://api.cloudflare.com',
  );
  endpoint.searchParams.set('per_page', '1');
  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${apiToken}`,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  const payload: unknown = await response.json();
  if (!response.ok || response.redirected) {
    throw new Error(`Workshop R2 inventory failed with HTTP ${response.status}`);
  }
  return r2ObjectListResponseSchema.parse(payload).result.length;
}

function createPool(connectionString: string, target: 'preview' | 'production'): Pool {
  neonConfig.webSocketConstructor = WebSocket;
  return new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    query_timeout: 30_000,
    statement_timeout: 30_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-empty-registry-rebuild-${target}`,
  });
}

async function main(): Promise<void> {
  const command = parseEmptyCloudflareRegistryRebuildArguments(
    process.argv.slice(2),
  );
  const environment = await readCloudflareEnvironment(
    workshopAppRoot,
    command.target,
    process.env,
  );
  const accountId = accountIdSchema.parse(environment.CLOUDFLARE_ACCOUNT_ID);
  const apiToken = apiTokenSchema.parse(environment.CLOUDFLARE_API_TOKEN);
  const connectionVariable = command.target === 'production'
    ? 'STORAGE_PROD_DATABASE_URL'
    : 'STORAGE_PREVIEW_DATABASE_URL';
  const connectionString = pooledPostgresUrlSchema.parse(
    environment[connectionVariable],
  );
  const bucketPrefix = command.target === 'production'
    ? 'daoyuan-workshop'
    : 'daoyuan-workshop-preview';
  const pool = createPool(connectionString, command.target);
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    const dependencies = {
      inspectDatabase: () => inspectDatabase(client as PoolClient, command.target),
      inspectStorage: async (): Promise<EmptyCloudflareRegistryStorageEvidence> => {
        const [publicObjectCount, privateObjectCount] = await Promise.all([
          readR2BucketObjectCount(
            accountId,
            apiToken,
            `${bucketPrefix}-public`,
          ),
          readR2BucketObjectCount(
            accountId,
            apiToken,
            `${bucketPrefix}-private`,
          ),
        ]);
        return Object.freeze({ publicObjectCount, privateObjectCount });
      },
      resetDatabase: async () => {
        const exactClient = client as PoolClient;
        await exactClient.query('begin');
        try {
          await exactClient.query(`lock table ${
            emptyCloudflareRegistryRebuildTableNames
              .map((table) => `public."${table}"`)
              .join(', ')
          } in access exclusive mode`);
          const storage = await dependencies.inspectStorage();
          validateEmptyCloudflareRegistryRebuildEvidence(
            await inspectDatabase(exactClient, command.target),
            storage,
            command.target,
          );
          await exactClient.query(`truncate table ${
            emptyCloudflareRegistryRebuildTableNames
              .map((table) => `public."${table}"`)
              .join(', ')
          }`);
          await exactClient.query(
            'alter sequence public.workshop_registry_generation_seq restart with 1',
          );
          await exactClient.query(
            'alter sequence public.workshop_registry_queue_ordinal_seq restart with 1',
          );
          const evidence = await inspectDatabase(exactClient, command.target);
          await exactClient.query('commit');
          return evidence;
        } catch (error) {
          await exactClient.query('rollback');
          throw error;
        }
      },
    };
    const outcome = await rebuildEmptyCloudflareRegistry(command, dependencies);
    process.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);
  } finally {
    client?.release();
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop empty Cloudflare Registry rebuild failed',
    );
    process.exitCode = 1;
  });
}
