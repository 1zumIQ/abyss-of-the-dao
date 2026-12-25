import { resolve } from 'node:path';

import * as Effect from 'effect/Effect';
import { readWranglerSource, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
import { CLOUDFLARE_API_URL, describeCloudflareRejection, readCloudflareEnvelope, type CloudflareEnvelope } from '@daoyuan/cli/cloudflare-api';
import type { CloudflareAccountCredentials, Target } from '@daoyuan/cli/target';
import * as z from 'zod';

import { portStep, withExchangeSignal } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { deploymentSource, type DeploymentSource } from '@daoyuan/cache/response-store-source';
import type { CacheBucket } from '@daoyuan/response-store-tooling/retention';

const REQUEST_TIMEOUT_MS = 30_000;
const LIST_PAGE_SIZE = 1000;

export const appSchema = z.enum(['wiki', 'workshop']);
export type CacheApp = z.infer<typeof appSchema>;
export type { Target as CacheTarget };

const workerConfigSchema = z.looseObject({
  r2_buckets: z.array(z.looseObject({ binding: z.string(), bucket_name: z.string().min(1) })),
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
  target: Target,
): Effect.fn.Return<CacheStorageTarget, unknown> {
  return yield* Effect.try({
    try: () => {
      const config = readWranglerSource(resolve(repositoryRoot, 'apps', app));
      const environment = wranglerTargetEnvironment(config, target);
      const section = environment ? config.env?.[environment] : config;
      if (!section) throw new Error(`apps/${app}/wrangler.jsonc does not define ${target}.`);
      const worker = workerConfigSchema.parse(section);
      const bucket = worker.r2_buckets.find(({ binding }) => binding === 'CACHE_BODIES');
      if (!bucket) throw new Error(`apps/${app} ${target} has no CACHE_BODIES bucket.`);
      return { worker: wranglerWorkerName(config, environment), bucket: bucket.bucket_name };
    },
    catch: (error) => error,
  });
});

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
  apiToken,
  fetch: fetchImplementation = fetch,
  runner = liveRunner,
}: CloudflareAccountCredentials & Readonly<{
  fetch?: typeof fetch;
  /** Runs each request's deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>): CloudflareClient {
  const accountUrl = `${CLOUDFLARE_API_URL}/accounts/${encodeURIComponent(accountId)}`;

  /**
   * One exchange under a deadline on the runner's clock, from sending the
   * request to reading its body: when the deadline passes, the request's
   * signal aborts the fetch or the stalled body, and the request rejects with
   * a `TimeoutError`. That is what a platform timeout gave while waiting for
   * the headers; one during the body read used to surface as an unreadable
   * body and is now a `TimeoutError` too.
   */
  function exchange(path: string, init: RequestInit): Effect.Effect<Readonly<{ response: Response; envelope: CloudflareEnvelope | null }>, unknown> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${apiToken}`);
    return withExchangeSignal(Effect.fnUntraced(function* (signal) {
      const response = yield* portStep(() => fetchImplementation(`${accountUrl}${path}`, { ...init, headers, signal }));
      const envelope = yield* readCloudflareEnvelope(response).pipe(
        Effect.mapError((error) => new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: HTTP ${response.status}, the response could not be read`, { cause: error })),
      );
      return { response, envelope };
    })).pipe(Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT_MS,
      orElse: () => Effect.fail(requestTimedOut()),
    }));
  }

  const request = Effect.fn('response-store.cloudflare-request')(function* (path: string, init: RequestInit = {}) {
    const { response, envelope } = yield* exchange(path, init);
    if (!response.ok || !envelope?.success) {
      return yield* Effect.fail(new Error(`Cloudflare API ${init.method ?? 'GET'} ${path.split('?')[0]} failed: ${describeCloudflareRejection(response, envelope)}`));
    }
    return envelope;
  });

  /** The Promise ports declare: each call runs on the client's runner, so its deadline uses that clock. */
  const run = <A>(effect: Effect.Effect<A, unknown>) => runPromise(effect, { runner });

  return {
    deployments(worker) {
      return deploymentSource(worker, path => run(request(path)));
    },
    bucket(name) {
      const objects = `/r2/buckets/${encodeURIComponent(name)}/objects`;
      return {
        list: ({ prefix, delimiter, cursor }) => run(Effect.gen(function* () {
          const query = new URLSearchParams({ prefix, per_page: String(LIST_PAGE_SIZE) });
          if (delimiter) query.set('delimiter', delimiter);
          if (cursor) query.set('cursor', cursor);
          const { result, result_info } = yield* request(`${objects}?${query}`);
          const { listed, info } = yield* Effect.try({
            try: () => ({ listed: objectsSchema.parse(result), info: objectPageInfoSchema.parse(result_info) }),
            catch: (cause) => new Error(`R2 listing of ${prefix} returned an unrecognized page.`, { cause }),
          });
          if (info?.is_truncated && !info.cursor) {
            return yield* Effect.fail(new Error(`R2 listing of ${prefix} was truncated without a cursor.`));
          }
          return {
            objects: listed.map(({ key, size }) => ({ key, size })),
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
