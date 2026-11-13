import { createHash } from 'node:crypto';

import { blocked } from '@daoyuan/cli/operation';
import type { CloudflareAccountCredentials, Target } from '@daoyuan/cli/target';
import type { ServerOwnedBlobPathname, WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import type { WorkshopDatabase, WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';
import type { EntryContentBackfillProvision } from '@daoyuan/app-manifest/provisions';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { workshopCloudflareCredentials } from '../storage/provision';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';
import { resolveWorkshopPostgresConfiguration } from './drizzle-config';
import {
  applyEntryContentBackfill,
  planEntryContentBackfill,
  verifyEntryContentBackfill,
  type EntryContentBackfillDependencies,
} from './entry-content-backfill';
import { workshopDatabaseEnvironment } from './provision';

type BackfillEnvironment = Readonly<{ dependencies: EntryContentBackfillDependencies; pool: Pool }>;

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const uploadResponseSchema = z.object({
  success: z.literal(true),
  result: z.object({ etag: z.string() }),
});

/**
 * Writes resources to the target's private bucket through the Cloudflare R2
 * object API. Compare the single-PUT response ETag with the sent bytes' MD5,
 * avoiding a second request and full download. The content-addressed SHA-256
 * identity was already calculated when the package's resources were collected.
 */
export function createCloudflarePrivateEntryContentStore(
  credentials: CloudflareAccountCredentials,
  bucket: string,
  fetchImplementation: typeof fetch = fetch,
): Pick<WorkshopBlobStorePort<'private'>, 'put'> {
  const objectUrl = (pathname: ServerOwnedBlobPathname) => (
    `${CLOUDFLARE_API}/accounts/${credentials.accountId}/r2/buckets/${bucket}/objects/${pathname.split('/').map(encodeURIComponent).join('/')}`
  );
  const headers = { authorization: `Bearer ${credentials.apiToken}` };
  return Object.freeze({
    async put(input) {
      const body = typeof input.body === 'string' ? Buffer.from(input.body, 'utf8') : Buffer.from(input.body as Buffer);
      if (body.byteLength > input.maximumSizeInBytes) throw new Error('The entry-content object is too large');
      const url = objectUrl(input.pathname);
      const written = await fetchImplementation(url, {
        method: 'PUT',
        headers: { ...headers, 'content-type': input.contentType },
        body,
      });
      if (!written.ok) throw new Error(`R2 object write failed with HTTP ${written.status}`);
      const { result } = uploadResponseSchema.parse(await written.json());
      const etag = result.etag.replace(/^"|"$/gu, '');
      if (etag !== createHash('md5').update(body).digest('hex')) {
        throw new Error('The R2 object write ETag does not match the uploaded bytes');
      }
      return {
        pathname: input.pathname,
        url,
        contentType: input.contentType,
        contentDisposition: 'inline',
        etag,
      };
    },
  });
}

async function environment(target: Target, context: Parameters<EntryContentBackfillProvision['environment']>[1]) {
  let connectionString: string;
  try {
    const configuration = resolveWorkshopPostgresConfiguration(
      target,
      await workshopDatabaseEnvironment(target, `db:migrate:${target}`, context),
    );
    connectionString = configuration.connectionString;
  } catch (error) {
    if (error instanceof Error && /^WORKSHOP_[A-Z_]+$/u.test(error.message)) {
      throw blocked(`Workshop ${target} database configuration is invalid: ${error.message}`);
    }
    throw error;
  }
  const credentials = await workshopCloudflareCredentials(target, context);
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 300_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 600_000,
    application_name: `daoyuan-workshop-entry-content-backfill-${target}`,
  });
  const database = drizzle(pool, { schema }) as unknown as WorkshopDatabase;
  const execute: WorkshopDatabaseExecutor = (operation) => operation(database);
  const backfill: BackfillEnvironment = {
    pool,
    dependencies: {
      execute,
      privateStore: createCloudflarePrivateEntryContentStore(credentials, WORKSHOP_PRIVATE_BUCKET_NAMES[target]),
      environment: target,
      generateId: () => uuidV7(),
    },
  };
  return backfill;
}

/** The Workshop Regex/script resource backfill, for the `db entry-content-*` commands. */
export const workshopEntryContentBackfill = {
  environment,
  plan: (backfill, options) => planEntryContentBackfill((backfill as BackfillEnvironment).dependencies, options),
  apply: (backfill, options) => applyEntryContentBackfill((backfill as BackfillEnvironment).dependencies, options),
  verify: (backfill) => verifyEntryContentBackfill((backfill as BackfillEnvironment).dependencies),
  close: (backfill) => (backfill as BackfillEnvironment).pool.end(),
} satisfies EntryContentBackfillProvision;
