import { CLOUDFLARE_API_URL, describeCloudflareRejection, readCloudflareEnvelope } from '@daoyuan/cli/cloudflare-api';
import { failed, OperationOutcomeError } from '@daoyuan/cli/operation';
import type { CloudflareAccountCredentials } from '@daoyuan/cli/target';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { fetchWithin } from '../../kernel/waiting';

/**
 * The Workers KV and Workflows REST calls the `wiki` commands
 * make: listing, reading and bulk-writing one Dataset namespace, starting one
 * instance of the publication Workflow.
 * Errors name the call and Cloudflare's messages, never the token.
 */
const REQUEST_TIMEOUT_MS = 120_000;

/**
 * One bulk write stays well below KV's 10,000 pairs and 100 MB per request.
 * A single pair larger than the byte budget is sent alone.
 */
export const KV_BULK_LIMITS = Object.freeze({ pairs: 1_000, bytes: 16 * 1024 * 1024 });

const pageInfoSchema = z.looseObject({ cursor: z.string().nullish() }).nullish();
const keysSchema = z.array(z.looseObject({ name: z.string(), metadata: z.unknown().optional() }));
const bulkResultSchema = z.looseObject({
  successful_key_count: z.number().optional(),
  unsuccessful_keys: z.array(z.string()).nullish(),
}).nullish();
const instanceSchema = z.looseObject({ id: z.string().min(1) });

export type ListedKey = Readonly<{ name: string; metadata?: unknown }>;
export type KvPair = Readonly<{ key: string; value: string }>;

export type WikiCloudflareClient = Readonly<{
  listKeys(prefix: string): Effect.Effect<ListedKey[], unknown>;
  /** A key's value, or null when the namespace has no such key. */
  getValue(key: string): Effect.Effect<string | null, unknown>;
  /** Writes every pair with the same key metadata, in bounded requests. */
  putBulk(pairs: readonly KvPair[], metadata: Readonly<Record<string, unknown>>): Effect.Effect<Readonly<{ requests: number }>, unknown>;
  /** Starts one Workflow instance and returns its ID. */
  startWorkflow(workflowName: string, params: unknown): Effect.Effect<string, unknown>;
}>;

/** Splits pairs into requests within {@link KV_BULK_LIMITS}, measured on the serialized body. */
export function bulkBatches<Pair>(pairs: readonly Pair[]): Pair[][] {
  const batches: Pair[][] = [];
  let batch: Pair[] = [];
  let bytes = 2;
  for (const pair of pairs) {
    const size = Buffer.byteLength(JSON.stringify(pair), 'utf8') + 1;
    if (batch.length > 0 && (batch.length >= KV_BULK_LIMITS.pairs || bytes + size > KV_BULK_LIMITS.bytes)) {
      batches.push(batch);
      batch = [];
      bytes = 2;
    }
    batch.push(pair);
    bytes += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

export function createWikiCloudflareClient(options: Readonly<{
  credentials: CloudflareAccountCredentials;
  namespaceId: string;
  signal: AbortSignal;
}>): WikiCloudflareClient {
  const { accountId, apiToken } = options.credentials;
  const namespace = `${CLOUDFLARE_API_URL}/accounts/${accountId}/storage/kv/namespaces/${encodeURIComponent(options.namespaceId)}`;

  /**
   * Sends a request and reads its response with `read`, both within the
   * request deadline, so a body that stalls is cut off with the request. A
   * response that breaks off fails like a request that got none.
   */
  function exchange<A>(
    operation: string,
    url: string,
    init: RequestInit,
    read: (response: Response) => Effect.Effect<A, unknown>,
  ): Effect.Effect<A, unknown> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${apiToken}`);
    const requestFailed = (error: unknown) => failed(`Cloudflare ${operation} request failed: ${(error as Error).name}`, { cause: error });
    return fetchWithin((signal) => portStep(() => fetch(url, { ...init, signal, headers })).pipe(
      Effect.flatMap(read),
      Effect.mapError((error) => (error instanceof OperationOutcomeError ? error : requestFailed(error))),
    ), { signal: options.signal, timeoutMs: REQUEST_TIMEOUT_MS, waitedFor: `Cloudflare ${operation} request` }).pipe(
      // The deadline's own failure carries the platform's TimeoutError name.
      Effect.mapError((error) => ((error as Error).name === 'TimeoutError' ? requestFailed(error) : error)),
    );
  }

  const json = Effect.fn('ops-cli.wiki.json')(function* (operation: string, url: string, init: RequestInit = {}) {
    const { response, envelope } = yield* exchange(operation, url, init, (response) => readCloudflareEnvelope(response).pipe(
      Effect.map((envelope) => ({ response, envelope })),
    ));
    if (!response.ok || !envelope?.success) {
      return yield* Effect.fail(failed(`Cloudflare ${operation} failed: ${describeCloudflareRejection(response, envelope)}`));
    }
    return envelope;
  });

  return {
    listKeys: Effect.fn('ops-cli.wiki.list-keys')(function* (prefix) {
      const keys: ListedKey[] = [];
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({ prefix, limit: '1000', ...(cursor ? { cursor } : {}) });
        const envelope = yield* json('KV key listing', `${namespace}/keys?${query}`);
        const page = keysSchema.safeParse(envelope.result);
        const info = pageInfoSchema.safeParse(envelope.result_info);
        if (!page.success || !info.success) {
          return yield* Effect.fail(failed('Cloudflare KV key listing returned an unexpected result', { cause: page.error ?? info.error }));
        }
        keys.push(...page.data);
        cursor = info.data?.cursor || undefined;
      } while (cursor !== undefined);
      return keys;
    }),
    getValue: Effect.fn('ops-cli.wiki.get-value')(function* (key) {
      return yield* exchange('KV read', `${namespace}/values/${encodeURIComponent(key)}`, {}, (response) => Effect.gen(function* () {
        if (response.status === 404) return null;
        if (!response.ok) {
          return yield* Effect.fail(failed(`Cloudflare KV read of ${key} failed: ${describeCloudflareRejection(response, yield* readCloudflareEnvelope(response))}`));
        }
        return yield* portStep(() => response.text());
      }));
    }),
    putBulk: Effect.fn('ops-cli.wiki.put-bulk')(function* (pairs, metadata) {
      const batches = bulkBatches(pairs.map(({ key, value }) => ({ key, value, metadata })));
      for (const batch of batches) {
        const envelope = yield* json('KV bulk write', `${namespace}/bulk`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(batch),
        });
        const result = bulkResultSchema.safeParse(envelope.result);
        if (!result.success) {
          return yield* Effect.fail(failed(`Cloudflare KV bulk write of ${batch.length} keys returned an unexpected result; how many it wrote is unknown`, { cause: result.error }));
        }
        const unsuccessful = result.data?.unsuccessful_keys ?? [];
        if (unsuccessful.length > 0) {
          return yield* Effect.fail(failed(`Cloudflare KV bulk write rejected ${unsuccessful.length} of ${batch.length} keys, first ${unsuccessful[0]}`));
        }
      }
      return { requests: batches.length };
    }),
    startWorkflow: Effect.fn('ops-cli.wiki.start-workflow')(function* (workflowName, params) {
      const envelope = yield* json(
        'Workflow instance creation',
        `${CLOUDFLARE_API_URL}/accounts/${accountId}/workflows/${encodeURIComponent(workflowName)}/instances`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params }) },
      );
      const instance = instanceSchema.safeParse(envelope.result);
      if (!instance.success) return yield* Effect.fail(failed('Cloudflare Workflow instance creation returned no instance ID', { cause: instance.error }));
      return instance.data.id;
    }),
  };
}
