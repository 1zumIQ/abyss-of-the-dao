import { failed } from '@daoyuan/cli/operation';
import type { CloudflareAccountCredentials } from '@daoyuan/cli/target';
import { z } from 'zod';

import { fetchWithin, type Waiting } from '../../kernel/waiting';

/**
 * The Workers KV and Workflows REST calls the `wiki` commands
 * make: listing, reading and bulk-writing one Dataset namespace, starting one
 * instance of the publication Workflow.
 * Errors name the call and Cloudflare's messages, never the token.
 */
const API_BASE_URL = 'https://api.cloudflare.com/client/v4';
const REQUEST_TIMEOUT_MS = 120_000;

/**
 * One bulk write stays well below KV's 10,000 pairs and 100 MB per request.
 * A single pair larger than the byte budget is sent alone.
 */
export const KV_BULK_LIMITS = Object.freeze({ pairs: 1_000, bytes: 16 * 1024 * 1024 });

const envelopeSchema = z.looseObject({
  success: z.boolean(),
  errors: z.array(z.looseObject({ code: z.number().optional(), message: z.string() })).nullish(),
  result: z.unknown().optional(),
  result_info: z.looseObject({ cursor: z.string().nullish() }).nullish(),
});
const keysSchema = z.array(z.looseObject({ name: z.string(), metadata: z.unknown().optional() }));
const bulkResultSchema = z.looseObject({
  successful_key_count: z.number().optional(),
  unsuccessful_keys: z.array(z.string()).nullish(),
});
const instanceSchema = z.looseObject({ id: z.string().min(1) });

export type ListedKey = Readonly<{ name: string; metadata?: unknown }>;
export type KvPair = Readonly<{ key: string; value: string }>;

export type WikiCloudflareClient = Readonly<{
  listKeys(prefix: string): Promise<ListedKey[]>;
  /** A key's value, or null when the namespace has no such key. */
  getValue(key: string): Promise<string | null>;
  /** Writes every pair with the same key metadata, in bounded requests. */
  putBulk(pairs: readonly KvPair[], metadata: Readonly<Record<string, unknown>>): Promise<Readonly<{ requests: number }>>;
  /** Starts one Workflow instance and returns its ID. */
  startWorkflow(workflowName: string, params: unknown): Promise<string>;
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
  /** Runs the request deadlines; tests pass a test clock. */
  runner?: Waiting['runner'];
}>): WikiCloudflareClient {
  const { accountId, apiToken } = options.credentials;
  const namespace = `${API_BASE_URL}/accounts/${accountId}/storage/kv/namespaces/${encodeURIComponent(options.namespaceId)}`;

  /**
   * Sends a request and reads its response with `read`, both within the
   * request deadline, so a body that stalls is cut off with the request.
   */
  async function exchange<A>(
    operation: string,
    url: string,
    init: RequestInit,
    read: (response: Response) => Promise<A>,
  ): Promise<A> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${apiToken}`);
    const requestFailed = (error: unknown) => failed(`Cloudflare ${operation} request failed: ${(error as Error).name}`, { cause: error });
    try {
      return await fetchWithin(async (signal) => {
        let response: Response;
        try {
          response = await fetch(url, { ...init, signal, headers });
        } catch (error) {
          throw requestFailed(error);
        }
        return read(response);
      }, { signal: options.signal, timeoutMs: REQUEST_TIMEOUT_MS, waitedFor: `Cloudflare ${operation} request`, runner: options.runner });
    } catch (error) {
      // The deadline's own failure carries the platform's TimeoutError name.
      throw (error as Error).name === 'TimeoutError' ? requestFailed(error) : error;
    }
  }

  async function json(operation: string, url: string, init: RequestInit = {}) {
    const { response, body } = await exchange(operation, url, init, async (response) => {
      let read: unknown;
      try {
        read = await response.json();
      } catch {
        read = undefined;
      }
      return { response, body: read };
    });
    const envelope = envelopeSchema.safeParse(body);
    if (!response.ok || !envelope.success || !envelope.data.success) {
      const messages = envelope.success
        ? (envelope.data.errors ?? []).map(({ code, message }) => (code === undefined ? message : `${code} ${message}`))
        : [];
      throw failed(`Cloudflare ${operation} failed (HTTP ${response.status})${messages.length > 0 ? `: ${messages.join('; ')}` : ''}`);
    }
    return envelope.data;
  }

  return {
    async listKeys(prefix) {
      const keys: ListedKey[] = [];
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({ prefix, limit: '1000', ...(cursor ? { cursor } : {}) });
        const envelope = await json('KV key listing', `${namespace}/keys?${query}`);
        const page = keysSchema.safeParse(envelope.result);
        if (!page.success) throw failed('Cloudflare KV key listing returned an unexpected result');
        keys.push(...page.data);
        cursor = envelope.result_info?.cursor || undefined;
      } while (cursor !== undefined);
      return keys;
    },
    async getValue(key) {
      return exchange('KV read', `${namespace}/values/${encodeURIComponent(key)}`, {}, async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw failed(`Cloudflare KV read of ${key} failed (HTTP ${response.status})`);
        return response.text();
      });
    },
    async putBulk(pairs, metadata) {
      const batches = bulkBatches(pairs.map(({ key, value }) => ({ key, value, metadata })));
      for (const batch of batches) {
        const envelope = await json('KV bulk write', `${namespace}/bulk`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(batch),
        });
        const result = bulkResultSchema.safeParse(envelope.result);
        const unsuccessful = result.success ? result.data.unsuccessful_keys ?? [] : [];
        if (unsuccessful.length > 0) {
          throw failed(`Cloudflare KV bulk write rejected ${unsuccessful.length} keys, first ${unsuccessful[0]}`);
        }
      }
      return { requests: batches.length };
    },
    async startWorkflow(workflowName, params) {
      const envelope = await json(
        'Workflow instance creation',
        `${API_BASE_URL}/accounts/${accountId}/workflows/${encodeURIComponent(workflowName)}/instances`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params }) },
      );
      const instance = instanceSchema.safeParse(envelope.result);
      if (!instance.success) throw failed('Cloudflare Workflow instance creation returned no instance ID');
      return instance.data.id;
    },
  };
}
