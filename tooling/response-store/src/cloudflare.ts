import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import * as Effect from 'effect/Effect';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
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
export const resolveStorageTarget = Effect.fn('response-store.resolve-storage-target')(function* (
  repositoryRoot: string,
  app: CacheApp,
  target: CacheTarget,
): Effect.fn.Return<CacheStorageTarget, unknown> {
  const source = yield* portStep(() => readFile(resolve(repositoryRoot, 'apps', app, 'wrangler.jsonc'), 'utf8'));
  return yield* Effect.try({
    try: () => {
      const errors: { error: number; offset: number; length: number }[] = [];
      const config = wranglerConfigSchema.parse(parseJsonc(source, errors, { allowTrailingComma: true }));
      if (errors.length > 0) throw new Error(`apps/${app}/wrangler.jsonc is invalid.`);
      const section = config.env?.[target] ?? (target === 'production' ? config : undefined);
      if (!section) throw new Error(`apps/${app}/wrangler.jsonc does not define ${target}.`);
      const worker = workerConfigSchema.parse(section);
      const bucket = worker.r2_buckets.find(({ binding }) => binding === 'CACHE_BODIES');
      if (!bucket) throw new Error(`apps/${app} ${target} has no CACHE_BODIES bucket.`);
      return { worker: worker.name, bucket: bucket.bucket_name };
    },
    catch: (error) => error,
  });
});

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
  function exchange(path: string, init: RequestInit): Effect.Effect<Readonly<{ response: Response; body: unknown }>, unknown> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return Effect.suspend(() => {
      // One signal for the request and its body read, so the deadline also stops a stalled body.
      const controller = new AbortController();
      return Effect.gen(function* () {
        const response = yield* portStep(() => fetchImplementation(`${accountUrl}${path}`, { ...init, headers, signal: controller.signal }));
        // The parsed body, or null when it is not JSON; a body that cannot be read (network, deadline) still fails.
        const body = yield* portStep(() => response.json() as Promise<unknown>).pipe(
          Effect.catchIf((error) => error instanceof SyntaxError, () => Effect.succeed(null)),
          Effect.mapError((error) => new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: HTTP ${response.status}, the response could not be read`, { cause: error })),
        );
        return { response, body };
      }).pipe(Effect.onInterrupt(() => Effect.sync(() => { controller.abort(); })));
    }).pipe(Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT_MS,
      orElse: () => Effect.fail(requestTimedOut()),
    }));
  }

  const request = Effect.fn('response-store.cloudflare-request')(function* (path: string, init: RequestInit = {}) {
    const { response, body } = yield* exchange(path, init);
    const parsed = envelopeSchema.safeParse(body);
    if (!response.ok || !parsed.success || !parsed.data.success) {
      const details = parsed.success && parsed.data.errors?.length
        ? parsed.data.errors.map(({ code, message }) => `${code ?? 'error'}: ${message}`).join('; ')
        : `HTTP ${response.status}${parsed.success ? '' : ', unexpected response body'}`;
      return yield* Effect.fail(new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: ${details}`));
    }
    return parsed.data;
  });

  /** The Promise ports declare: each call runs on the client's runner, so its deadline uses that clock. */
  const run = <A>(effect: Effect.Effect<A, unknown>) => runPromise(effect.pipe(Effect.catchDefect(Effect.fail)), { runner });

  return {
    deployments(worker) {
      const script = `/workers/scripts/${encodeURIComponent(worker)}`;
      return {
        deployments: () => run(Effect.gen(function* () {
          const { result } = yield* request(`${script}/deployments`);
          return deploymentsSchema.parse(result).deployments.map((deployment) => ({
            createdOn: deployment.created_on,
            versionIds: deployment.versions.map(({ version_id }) => version_id),
          }));
        })),
        versions: () => run(Effect.gen(function* () {
          const versions: { id: string; createdOn: string }[] = [];
          for (let page = 1; ; page += 1) {
            const { result, result_info } = yield* request(
              `${script}/versions?page=${page}&per_page=${VERSION_PAGE_SIZE}`,
            );
            const { items } = versionsSchema.parse(result);
            versions.push(...items.map(({ id, metadata }) => ({ id, createdOn: metadata.created_on })));
            const { total_count } = versionPageInfoSchema.parse(result_info);
            if (versions.length >= total_count) return versions;
            if (items.length === 0) {
              return yield* Effect.fail(new Error(`Worker ${worker} listed ${versions.length} of ${total_count} versions.`));
            }
          }
        })),
      };
    },
    bucket(name) {
      const objects = `/r2/buckets/${encodeURIComponent(name)}/objects`;
      return {
        list: ({ prefix, delimiter, cursor }) => run(Effect.gen(function* () {
          const query = new URLSearchParams({ prefix, per_page: String(LIST_PAGE_SIZE) });
          if (delimiter) query.set('delimiter', delimiter);
          if (cursor) query.set('cursor', cursor);
          const { result, result_info } = yield* request(`${objects}?${query}`);
          const info = objectPageInfoSchema.parse(result_info);
          if (info?.is_truncated && !info.cursor) {
            return yield* Effect.fail(new Error(`R2 listing of ${prefix} was truncated without a cursor.`));
          }
          return {
            objects: objectsSchema.parse(result).map(({ key, size }) => ({ key, size })),
            prefixes: info?.delimited ?? [],
            cursor: info?.is_truncated ? info.cursor : undefined,
          };
        })),
        delete: (keys) => run(Effect.asVoid(request(objects, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(keys),
        }))),
      };
    },
  };
}
