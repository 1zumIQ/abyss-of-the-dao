import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import type { PlanDryRunTask } from './plan.ts';

export type TurboTask = PlanDryRunTask & {
  hash: string;
  resolvedTaskDefinition: { cache: boolean };
  cache: { source?: string; sha?: string; timeSaved?: number };
};

function size(bytes: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(bytes));
  return buffer;
}

// Turbo's dry run only queries metadata. Authenticate the compressed bytes
// before a hit can suppress execution. The v2 signature uses an empty team ID
// for slug-based requests. See turborepo-cache/src/signature_authentication.rs.
async function signedArtifact(hash: string, env: NodeJS.ProcessEnv, request: typeof fetch, signal: AbortSignal) {
  const { TURBO_API, TURBO_TEAM, TURBO_TOKEN, TURBO_REMOTE_CACHE_SIGNATURE_KEY: key } = env;
  if (!TURBO_API || !TURBO_TEAM || !TURBO_TOKEN || !key || Buffer.byteLength(key) < 32) return false;
  const url = new URL(`v8/artifacts/${hash}`, `${TURBO_API.replace(/\/$/u, '')}/`);
  url.searchParams.set('slug', TURBO_TEAM);
  const response = await request(url, {
    headers: { authorization: `Bearer ${TURBO_TOKEN}` }, redirect: 'error', signal,
  });
  const tag = response.headers.get('x-artifact-tag');
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || !response.body || !tag || !Number.isSafeInteger(length) || length <= 0) {
    await response.body?.cancel();
    return false;
  }
  const mac = createHmac('sha256', key);
  for (const field of ['artifact-signature:v2', hash, '']) mac.update(size(Buffer.byteLength(field))).update(field);
  mac.update(size(length));
  const reader = response.body.getReader();
  let received = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    received += chunk.value.byteLength;
    mac.update(chunk.value);
  }
  const expected = Buffer.from(mac.digest('base64'));
  const supplied = Buffer.from(tag);
  return received === length && supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

// The immutable Actions cache key identifies the successful run and attempt.
// The file contains only opaque tags. Recompute each from the current graph,
// never read task names, commands or paths from the previous checkout.
export function planCache(env: NodeJS.ProcessEnv, previous = '', request = fetch) {
  const { PR_RESULTS_KEY, PR_PREVIOUS_KEY, GITHUB_REF, DAOYUAN_CI_TOOLCHAIN, TURBO_REMOTE_CACHE_SIGNATURE_KEY: key } = env;
  const tag = env.GITHUB_EVENT_NAME === 'pull_request' && GITHUB_REF && /^refs\/pull\/[1-9]\d*\/merge$/u.test(GITHUB_REF)
    && DAOYUAN_CI_TOOLCHAIN && PR_RESULTS_KEY && key && Buffer.byteLength(key) >= 32
    ? (task: TurboTask, run: string) => createHmac('sha256', key)
      .update(JSON.stringify(['pr-checks-v2', GITHUB_REF, DAOYUAN_CI_TOOLCHAIN, run, task.taskId, task.hash]))
      .digest('hex')
    : undefined;
  const saved = new Set(previous.trim().split(' '));
  const candidate: string[] = [];
  let reused = 0;
  const signal = AbortSignal.timeout(30_000);

  async function verifyHits(tasks: readonly TurboTask[]): Promise<TurboTask[]> {
    const verified = new Map<TurboTask, TurboTask>();
    await Readable.from(tasks).forEach(async (task: TurboTask) => {
      if (!task.resolvedTaskDefinition?.cache || !/^[a-f0-9]{16}$/u.test(task.hash) || env.TURBO_FORCE === 'true') return;
      if (tag && PR_RESULTS_KEY) candidate.push(tag(task, PR_RESULTS_KEY));
      if (task.cache.status !== 'HIT') return;
      if (task.cache.source === 'LOCAL' && !env.GITHUB_ACTIONS) verified.set(task, task);
      if (task.cache.source !== 'REMOTE') return;
      if (tag && PR_PREVIOUS_KEY && saved.has(tag(task, PR_PREVIOUS_KEY))) {
        reused++;
        verified.set(task, { ...task, cache: { status: 'HIT', source: 'PR' } });
      } else if (!signal.aborted && await signedArtifact(task.hash, env, request, signal).catch(() => false)) {
        verified.set(task, task);
      }
    }, { concurrency: 10 });
    return tasks.map((task) => task.cache.status === 'HIT'
      ? verified.get(task) ?? { ...task, cache: { status: 'MISS' } }
      : task);
  }

  // A Ready transition with no new checks can keep using the original entry.
  return { verifyHits, candidate: () => candidate.length > reused ? candidate.join(' ') : '' };
}
