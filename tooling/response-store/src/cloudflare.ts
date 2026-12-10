import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import * as Effect from 'effect/Effect';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { CacheBucket, DeploymentSource } from '@daoyuan/response-store-tooling/retention';

const API_BASE_URL = 'https://api.cloudflare.com/client/v4';
const REQUEST_TIMEOUT_MS = 30_000;
const LIST_PAGE_SIZE = 1000;
const VERSION_PAGE_SIZE = 100;

export const appSchema = z.enum(['wiki', 'workshop']);
export const targetSchema = z.enum(['preview', 'production']);
export type CacheApp = z.infer<typeof appSchema>;
export type CacheTarget = z.infer<typeof targetSchema>;

const workerConfigSchema = z.looseObject({
  name: z.string().min(1),
  r2_buckets: z.array(z.looseObject({ binding: z.string(), bucket_name: z.string().min(1) })),
});
const wranglerConfigSchema = z.looseObject({
  env: z.record(z.string(), z.unknown()).optional(),
});

export type CacheStorageTarget = Readonly<{ worker: string; bucket: string }>;

/**
 * The Worker and Response Store bucket of a deployed app, read from its
 * checked-in Wrangler configuration. Production is `env.production` when the
 * app defines one (Workshop) and the top level otherwise (Wiki).
 */
export async function resolveStorageTarget(
  repositoryRoot: string,
  app: CacheApp,
  target: CacheTarget,
): Promise<CacheStorageTarget> {
  const errors: { error: number; offset: number; length: number }[] = [];
  const config = wranglerConfigSchema.parse(parseJsonc(
    await readFile(resolve(repositoryRoot, 'apps', app, 'wrangler.jsonc'), 'utf8'),
    errors,
    { allowTrailingComma: true },
  ));
  if (errors.length > 0) throw new Error(`apps/${app}/wrangler.jsonc is invalid.`);
  const section = config.env?.[target] ?? (target === 'production' ? config : undefined);
  if (!section) throw new Error(`apps/${app}/wrangler.jsonc does not define ${target}.`);
  const worker = workerConfigSchema.parse(section);
  const bucket = worker.r2_buckets.find(({ binding }) => binding === 'CACHE_BODIES');
  if (!bucket) throw new Error(`apps/${app} ${target} has no CACHE_BODIES bucket.`);
  return { worker: worker.name, bucket: bucket.bucket_name };
}

const envelopeSchema = z.looseObject({
  success: z.boolean(),
  // The Workers versions endpoint returns `errors: null` on success.
  errors: z.array(z.looseObject({ code: z.number().optional(), message: z.string() })).nullish(),
  result: z.unknown().optional(),
  result_info: z.unknown().optional(),
});
const deploymentsSchema = z.looseObject({
  deployments: z.array(z.looseObject({
    created_on: z.string(),
    versions: z.array(z.looseObject({ version_id: z.string() })),
  })),
});
const versionsSchema = z.looseObject({
  items: z.array(z.looseObject({
    id: z.string(),
    metadata: z.looseObject({ created_on: z.string() }),
  })),
});
const versionPageInfoSchema = z.looseObject({ total_count: z.number() });
const objectsSchema = z.array(z.looseObject({ key: z.string(), size: z.number() }));
const objectPageInfoSchema = z.looseObject({
  cursor: z.string().optional(),
  is_truncated: z.boolean().optional(),
  delimited: z.array(z.string()).optional(),
}).optional();

export type CloudflareClient = Readonly<{
  deployments(worker: string): DeploymentSource;
  bucket(name: string): CacheBucket;
}>;

/** The parsed body, or null when it is not JSON; a body that cannot be read (network, deadline) still rejects. */
async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** What a request rejects with when its deadline passes: the failure `AbortSignal.timeout` gave. */
function requestTimedOut(): DOMException {
  return new DOMException('The operation was aborted due to timeout', 'TimeoutError');
}

export function createCloudflareClient({
  accountId,
  token,
  fetch: fetchImplementation = fetch,
  runner = liveRunner,
}: Readonly<{
  accountId: string;
  token: string;
  fetch?: typeof fetch;
  /** Runs each request's deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>): CloudflareClient {
  const accountUrl = `${API_BASE_URL}/accounts/${encodeURIComponent(accountId)}`;

  /**
   * One exchange under a deadline on the runner's clock, from sending the
   * request to reading its body: when the deadline passes, the request's
   * signal aborts the fetch or the stalled body, and the request rejects with
   * a `TimeoutError`. That is what a platform timeout gave while waiting for
   * the headers; one during the body read used to surface as an unreadable
   * body and is now a `TimeoutError` too.
   */
  function exchange(path: string, init: RequestInit): Promise<Readonly<{ response: Response; body: unknown }>> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    const sent = Effect.tryPromise({
      try: async (signal) => {
        const response = await fetchImplementation(`${accountUrl}${path}`, { ...init, headers, signal });
        const body = await readJsonBody(response).catch((error: unknown) => {
          throw new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: HTTP ${response.status}, the response could not be read`, { cause: error });
        });
        return { response, body };
      },
      // The request's failures stay as raised: the CLI prints their message and cause.
      catch: (error) => error,
    }).pipe(Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT_MS,
      orElse: () => Effect.fail(requestTimedOut()),
    }));
    return runPromise(sent, { runner });
  }

  async function request(path: string, init: RequestInit = {}) {
    const { response, body } = await exchange(path, init);
    const parsed = envelopeSchema.safeParse(body);
    if (!response.ok || !parsed.success || !parsed.data.success) {
      const details = parsed.success && parsed.data.errors?.length
        ? parsed.data.errors.map(({ code, message }) => `${code ?? 'error'}: ${message}`).join('; ')
        : `HTTP ${response.status}${parsed.success ? '' : ', unexpected response body'}`;
      throw new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: ${details}`);
    }
    return parsed.data;
  }

  return {
    deployments(worker) {
      const script = `/workers/scripts/${encodeURIComponent(worker)}`;
      return {
        async deployments() {
          const { result } = await request(`${script}/deployments`);
          return deploymentsSchema.parse(result).deployments.map((deployment) => ({
            createdOn: deployment.created_on,
            versionIds: deployment.versions.map(({ version_id }) => version_id),
          }));
        },
        async versions() {
          const versions: { id: string; createdOn: string }[] = [];
          for (let page = 1; ; page += 1) {
            const { result, result_info } = await request(
              `${script}/versions?page=${page}&per_page=${VERSION_PAGE_SIZE}`,
            );
            const { items } = versionsSchema.parse(result);
            versions.push(...items.map(({ id, metadata }) => ({ id, createdOn: metadata.created_on })));
            const { total_count } = versionPageInfoSchema.parse(result_info);
            if (versions.length >= total_count) return versions;
            if (items.length === 0) {
              throw new Error(`Worker ${worker} listed ${versions.length} of ${total_count} versions.`);
            }
          }
        },
      };
    },
    bucket(name) {
      const objects = `/r2/buckets/${encodeURIComponent(name)}/objects`;
      return {
        async list({ prefix, delimiter, cursor }) {
          const query = new URLSearchParams({ prefix, per_page: String(LIST_PAGE_SIZE) });
          if (delimiter) query.set('delimiter', delimiter);
          if (cursor) query.set('cursor', cursor);
          const { result, result_info } = await request(`${objects}?${query}`);
          const info = objectPageInfoSchema.parse(result_info);
          if (info?.is_truncated && !info.cursor) {
            throw new Error(`R2 listing of ${prefix} was truncated without a cursor.`);
          }
          return {
            objects: objectsSchema.parse(result).map(({ key, size }) => ({ key, size })),
            prefixes: info?.delimited ?? [],
            cursor: info?.is_truncated ? info.cursor : undefined,
          };
        },
        async delete(keys) {
          await request(objects, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(keys),
          });
        },
      };
    },
  };
}
