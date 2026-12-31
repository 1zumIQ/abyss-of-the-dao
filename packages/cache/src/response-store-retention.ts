import 'server-only';

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as z from 'zod';

import { CACHE_ROOT, cacheVersionPrefix, classifyPrefixes, DEFAULT_SETTLE_MS, isVersionId, type WorkerVersion } from '@daoyuan/cache/response-store-policy';
import { deploymentSource } from '@daoyuan/cache/response-store-source';

type Env = {
  RESPONSE_STORE_READER: string;
  CACHE_BODIES: R2Bucket;
  CACHE_METADATA: DurableObjectNamespace;
  CF_VERSION_METADATA: WorkerVersionMetadata;
};

const reader = z.object({
  account: z.string().regex(/^[a-f0-9]{32}$/u),
  namespace: z.string().regex(/^[a-f0-9]{32}$/u),
  worker: z.string().regex(/^daoyuan-(wiki|workshop)(-preview)?$/u),
  token: z.string().min(1),
});
const envelope = z.object({ success: z.literal(true), result: z.unknown(), result_info: z.unknown().optional() });
const objects = z.array(z.object({ id: z.string(), hasStoredData: z.boolean() }));
const pagination = z.object({ cursor: z.string().nullish() }).nullish();
const policy = { rollbackDepth: 0, retain: [], settleMs: DEFAULT_SETTLE_MS };

function inventory(env: Env, input: z.infer<typeof reader>) {
  const { account, namespace, worker, token } = input;
  const read = promiseFunction(Effect.fn('cache.read-metadata')(function* (path: string) {
    const response = yield* portStep(() => fetch('https://api.cloudflare.com/client/v4/accounts/' + account + path, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'manual',
    }));
    if (!response.ok) throw new Error('Worker metadata unavailable (' + response.status + ')');
    return envelope.parse(yield* portStep(() => response.json()));
  }));

  const storedIds = Effect.fn('cache.stored-ids')(function* () {
    const ids = new Set<string>();
    const query = new URLSearchParams({ limit: '1000' });
    for (;;) {
      const page = yield* portStep(() => read('/workers/durable_objects/namespaces/' + namespace + '/objects?' + query));
      const rows = objects.parse(page.result);
      for (const row of rows) if (row.hasStoredData) ids.add(row.id);
      const cursor = pagination.parse(page.result_info)?.cursor;
      if (!cursor || !rows.length) return ids;
      query.set('cursor', cursor);
    }
  });

  const source = deploymentSource(worker, read);
  const discover = promiseFunction(Effect.fn('cache.discover')(function* () {
    const prefixes = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = yield* portStep(() => env.CACHE_BODIES.list({ prefix: CACHE_ROOT, delimiter: '/', cursor }));
      for (const prefix of page.delimitedPrefixes) prefixes.add(prefix);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const [versions, stored, deployments] = yield* Effect.all([portStep(source.versions), storedIds(), portStep(source.deployments)]);
    if (!versions.some(v => v.id === env.CF_VERSION_METADATA.id)) throw new Error('Reader does not match this Worker');
    // Both self-contained adapters use one r2-v2 shard. Include metadata left behind by older R2-only runs.
    const metadata = new Set<string>();
    for (const { id } of versions) {
      if (!isVersionId(id)) continue;
      if (stored.has(env.CACHE_METADATA.idFromName(id + ':r2-v2').toString())) {
        prefixes.add(cacheVersionPrefix(id));
        metadata.add(id);
      }
    }
    const created = new Map(versions.map(v => [v.id, v.createdOn]));
    return classifyPrefixes({ prefixes: [...prefixes], deployments, versions, policy, now: yield* Clock.currentTimeMillis })
      .flatMap(({ class: state, versionId }) => state === 'retired' && versionId
        ? [{ id: versionId, metadata: metadata.has(versionId), createdOn: created.get(versionId)! }] : []);
  }));

  // Re-check the deployment inside the retried step. The discovery result can predate a rollback.
  const removePage = promiseFunction(Effect.fn('cache.remove-page')(function* (
    { id, metadata, createdOn }: WorkerVersion & { metadata: boolean },
    attempt: number,
  ) {
    const prefix = cacheVersionPrefix(id);
    const page = yield* portStep(() => env.CACHE_BODIES.list({ prefix, limit: 1000 }));
    const deployments = yield* portStep(source.deployments);
    if (!deployments.length || deployments.some(d => !d.versionIds.every(isVersionId))) throw new Error('Invalid deployment');
    const [state] = classifyPrefixes({
      prefixes: [prefix], deployments, policy, now: yield* Clock.currentTimeMillis,
      versions: [{ id, createdOn }],
    });
    if (state?.class !== 'retired') return { status: 'protected' } as const;
    if (page.objects.length) {
      yield* portStep(() => env.CACHE_BODIES.delete(page.objects.map(item => item.key)));
      return { status: 'page', count: page.objects.length, bytes: page.objects.reduce((n, o) => n + o.size, 0) } as const;
    }
    if (page.truncated) throw new Error('Incomplete R2 listing');
    if (!metadata) return { status: 'absent' } as const;
    const name = id + ':r2-v2';
    const ns = env.CACHE_METADATA;
    if (attempt > 1 && !(yield* storedIds()).has(ns.idFromName(name).toString())) return { status: 'absent' } as const;
    const shard = ns.getByName(name) as DurableObjectStub & {
      retire(versionId: string): Promise<'retired' | 'absent' | 'busy' | 'protected'>;
    };
    return { status: yield* portStep(() => shard.retire(id)) };
  }));
  return { discover, removePage };
}

export class ResponseStoreRetentionWorkflow extends WorkflowEntrypoint<Env> {
  run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    return runPromise(retain(this.env, step));
  }
}

const retain = Effect.fn('cache.retain')(function* (env: Env, step: WorkflowStep) {
  const input = yield* Effect.try({
    try: () => reader.parse(JSON.parse(env.RESPONSE_STORE_READER)),
    // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- A JSON parse error quotes the value, and the reader configuration holds a secret.
    catch: () => new Error('Response Store metadata reader unavailable'),
  });
  const { discover, removePage } = inventory(env, input);
  const candidates = yield* portStep(() => step.do('Discover retired versions', discover));
  const summary = { bodies: 0, bytes: 0, metadata: 0, deferred: 0 };
  for (const [index, candidate] of candidates.entries()) {
    // Re-list the first remaining page so a lost acknowledgement needs no persisted keys or cursor.
    for (let batch = 1; ; batch++) {
      const result = yield* portStep(() => step.do(
        'Version ' + index + ' batch ' + batch,
        ({ attempt }) => removePage(candidate, attempt),
      ));
      if (result.status === 'page') {
        summary.bodies += result.count;
        summary.bytes += result.bytes;
        continue;
      }
      if (result.status === 'retired') summary.metadata++;
      if (result.status === 'protected' || result.status === 'busy') summary.deferred++;
      break;
    }
  }
  return summary;
});
