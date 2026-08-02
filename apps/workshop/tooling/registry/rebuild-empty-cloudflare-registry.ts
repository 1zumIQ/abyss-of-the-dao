import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import WebSocket from 'ws';

import { readCloudflareDeploymentInput } from '../environment/cloudflare-environment';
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
        environment = 'preview'
        and trust_domain = 'preview'
        and kind in ('snapshot_renewal', 'card_manifests_changed')
        and status in ('failed', 'succeeded')
        and package_record_id is null
        and release_id is null
        and release_publication_id is null
        and planned_release_id is null
        and source_availability_revision is null
      ))
      + (select count(*) from public.workshop_registry_objects where not (
        environment = 'preview'
        and trust_domain = 'preview'
        and kind = 'index'
        and status in ('planned', 'written', 'verified')
        and release_publication_id is null
        and planned_release_id is null
      ))
      + (select count(*) from public.workshop_registry_snapshots where not (
        environment = 'preview'
        and trust_domain = 'preview'
        and status in ('current', 'superseded', 'failed')
      ))
      + (select count(*) from public.workshop_registry_heads where not (
        environment = 'preview' and trust_domain = 'preview'
      ))
    )::text
  ) as "invalidRegistryRows"
`;

const databaseSummaryRowSchema = z.object({
  activeRegistryRows: z.string().regex(/^(0|[1-9][0-9]*)$/u),
  invalidRegistryRows: z.string().regex(/^(0|[1-9][0-9]*)$/u),
});

async function inspectDatabase(
  client: PoolClient,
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
  const summaryResult = await client.query(registrySummarySql);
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

function createPool(connectionString: string): Pool {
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
    application_name: 'daoyuan-workshop-empty-registry-rebuild-preview',
  });
}

async function main(): Promise<void> {
  const mode = parseEmptyCloudflareRegistryRebuildArguments(
    process.argv.slice(2),
  );
  const input = await readCloudflareDeploymentInput(
    workshopAppRoot,
    'preview',
    process.env,
  );
  if (input.apiToken === null) {
    throw new Error('Workshop Cloudflare API token is unavailable');
  }
  const connectionString = input.runtimeSecrets.STORAGE_PREVIEW_DATABASE_URL;
  const pool = createPool(connectionString);
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    const dependencies = {
      inspectDatabase: () => inspectDatabase(client as PoolClient),
      inspectStorage: async (): Promise<EmptyCloudflareRegistryStorageEvidence> => {
        const [publicObjectCount, privateObjectCount] = await Promise.all([
          readR2BucketObjectCount(
            input.accountId,
            input.apiToken as string,
            'daoyuan-workshop-preview-public',
          ),
          readR2BucketObjectCount(
            input.accountId,
            input.apiToken as string,
            'daoyuan-workshop-preview-private',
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
            await inspectDatabase(exactClient),
            storage,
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
          const evidence = await inspectDatabase(exactClient);
          await exactClient.query('commit');
          return evidence;
        } catch (error) {
          await exactClient.query('rollback');
          throw error;
        }
      },
    };
    const outcome = await rebuildEmptyCloudflareRegistry(mode, dependencies);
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
