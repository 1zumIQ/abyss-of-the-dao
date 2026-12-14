import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import type { PlanDryRunTask } from './plan.ts';

/**
 * Why the planner accepted or scheduled a task Turbo considered. Only `pr`,
 * `signed` and `local` let a hit skip execution.
 *
 * - `absent`: Turbo's metadata query found no entry.
 * - `forced`: `TURBO_FORCE` ignores every entry.
 * - `unverifiable`: no reader or signing key can check the bytes, or the hit
 *   is in a CI runner's own local cache.
 * - `expired`: metadata named an entry whose download returned 404.
 * - `download-error`: the download failed, was truncated or lacked a tag.
 * - `invalid-signature`: the bytes do not match the signature key.
 * - `budget`: the batch's time budget ran out before the check finished.
 */
export type Verdict = 'pr' | 'signed' | 'local' | 'absent' | 'forced' | 'unverifiable' | 'expired'
  | 'download-error' | 'invalid-signature' | 'budget';
export const verdicts: readonly Verdict[] = ['pr', 'signed', 'local', 'absent', 'forced', 'unverifiable', 'expired',
  'download-error', 'invalid-signature', 'budget'];

export type TurboTask = PlanDryRunTask & {
  hash: string;
  resolvedTaskDefinition: { cache: boolean };
  cache: { source?: string; sha?: string; timeSaved?: number };
  verdict?: Verdict;
};

/** One `verifyHits` call: its counts and the budget left when it finished. */
export type BatchReport = Readonly<{
  label: string;
  counts: Readonly<Partial<Record<Verdict, number>>>;
  startedMs: number;
  leftMs: number;
}>;

function size(bytes: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(bytes));
  return buffer;
}

// Turbo's dry run only queries metadata. Authenticate the compressed bytes
// before a hit can suppress execution. The v2 signature uses an empty team ID
// for slug-based requests. See turborepo-cache/src/signature_authentication.rs.
async function signedArtifact(
  hash: string, env: NodeJS.ProcessEnv, request: typeof fetch, signal: AbortSignal,
): Promise<'signed' | 'expired' | 'download-error' | 'invalid-signature'> {
  const { TURBO_API, TURBO_TEAM, TURBO_TOKEN, TURBO_REMOTE_CACHE_SIGNATURE_KEY: key } = env;
  const url = new URL(`v8/artifacts/${hash}`, `${TURBO_API!.replace(/\/$/u, '')}/`);
  url.searchParams.set('slug', TURBO_TEAM!);
  const response = await request(url, {
    headers: { authorization: `Bearer ${TURBO_TOKEN}` }, redirect: 'error', signal,
  });
  const tag = response.headers.get('x-artifact-tag');
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || !response.body || !tag || !Number.isSafeInteger(length) || length <= 0) {
    await response.body?.cancel();
    return response.status === 404 ? 'expired' : 'download-error';
  }
  const mac = createHmac('sha256', key!);
  for (const field of ['artifact-signature:v2', hash, '']) mac.update(size(Buffer.byteLength(field))).update(field);
  mac.update(size(length));
  const reader = response.body.getReader();
  let received = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    received += chunk.value.byteLength;
    mac.update(chunk.value);
  }
  if (received !== length) return 'download-error';
  const expected = Buffer.from(mac.digest('base64'));
  const supplied = Buffer.from(tag);
  return supplied.length === expected.length && timingSafeEqual(expected, supplied) ? 'signed' : 'invalid-signature';
}

/** Each batch gets its own budget from its first lookup, not from planner start. */
export const verificationBudgetMs = 30_000;

// The immutable Actions cache key identifies the successful run and attempt.
// The file contains only opaque tags. Recompute each from the current graph,
// never read task names, commands or paths from the previous checkout.
export function planCache(env: NodeJS.ProcessEnv, previous = '', request = fetch, budgetMs = verificationBudgetMs) {
  const { PR_RESULTS_KEY, PR_PREVIOUS_KEY, GITHUB_REF, DAOYUAN_CI_TOOLCHAIN, TURBO_REMOTE_CACHE_SIGNATURE_KEY: key } = env;
  const tag = env.GITHUB_EVENT_NAME === 'pull_request' && GITHUB_REF && /^refs\/pull\/[1-9]\d*\/merge$/u.test(GITHUB_REF)
    && DAOYUAN_CI_TOOLCHAIN && PR_RESULTS_KEY && key && Buffer.byteLength(key) >= 32
    ? (task: TurboTask, run: string) => createHmac('sha256', key)
      .update(JSON.stringify(['pr-checks-v2', GITHUB_REF, DAOYUAN_CI_TOOLCHAIN, run, task.taskId, task.hash]))
      .digest('hex')
    : undefined;
  const canVerify = Boolean(env.TURBO_API && env.TURBO_TEAM && env.TURBO_TOKEN && key && Buffer.byteLength(key) >= 32);
  const saved = new Set(previous.trim().split(' '));
  const candidate: string[] = [];
  const reports: BatchReport[] = [];
  const origin = performance.now();
  let reused = 0;

  async function check(task: TurboTask, signal: AbortSignal): Promise<Verdict> {
    if (task.cache.status !== 'HIT') return 'absent';
    if (task.cache.source === 'LOCAL' && !env.GITHUB_ACTIONS) return 'local';
    if (task.cache.source !== 'REMOTE') return 'unverifiable';
    if (tag && PR_PREVIOUS_KEY && saved.has(tag(task, PR_PREVIOUS_KEY))) return 'pr';
    if (!canVerify) return 'unverifiable';
    if (signal.aborted) return 'budget';
    return signedArtifact(task.hash, env, request, signal)
      .catch((): Verdict => (signal.aborted ? 'budget' : 'download-error'));
  }

  async function verifyHits(tasks: readonly TurboTask[], label = 'tasks'): Promise<TurboTask[]> {
    const started = performance.now();
    const signal = AbortSignal.timeout(budgetMs);
    const checked = new Map<TurboTask, Verdict>();
    await Readable.from(tasks).forEach(async (task: TurboTask) => {
      if (!task.resolvedTaskDefinition?.cache || !/^[a-f0-9]{16}$/u.test(task.hash)) return;
      if (env.TURBO_FORCE === 'true') {
        checked.set(task, 'forced');
        return;
      }
      if (tag && PR_RESULTS_KEY) candidate.push(tag(task, PR_RESULTS_KEY));
      checked.set(task, await check(task, signal));
    }, { concurrency: 10 });
    const counts: Partial<Record<Verdict, number>> = {};
    for (const verdict of checked.values()) counts[verdict] = (counts[verdict] ?? 0) + 1;
    reused += counts.pr ?? 0;
    reports.push({
      label, counts, startedMs: Math.round(started - origin),
      leftMs: Math.max(0, Math.round(budgetMs - (performance.now() - started))),
    });
    return tasks.map((task) => {
      const verdict = checked.get(task);
      if (!verdict) return task;
      if (verdict === 'pr') return { ...task, verdict, cache: { status: 'HIT', source: 'PR' } };
      if (verdict === 'signed' || verdict === 'local') return { ...task, verdict };
      return { ...task, verdict, cache: { status: 'MISS' } };
    });
  }

  // A Ready transition with no new checks can keep using the original entry.
  return {
    verifyHits,
    candidate: () => candidate.length > reused ? candidate.join(' ') : '',
    reports: (): readonly BatchReport[] => reports,
  };
}

/** A secret-free table of each batch's verdicts and remaining budget. */
export function verificationSummary(reports: readonly BatchReport[], env: NodeJS.ProcessEnv): string[] {
  const mode = env.TURBO_CACHE ?? 'local:rw';
  const access = !env.TURBO_TOKEN ? 'local only' : /remote:rw/u.test(mode) ? 'remote read/write' : 'shared read-only';
  const used = verdicts.filter((verdict) => reports.some((report) => report.counts[verdict]));
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  if (!used.length) return [`Cache access: ${access} (\`${mode}\`). No cache entries to verify.`];
  return [
    `Cache access: ${access} (\`${mode}\`). Each batch has ${seconds(verificationBudgetMs)} s from its first lookup.`,
    '',
    `| Batch | Started (s) | ${used.join(' | ')} | Budget left (s) |`,
    `| --- | ---: | ${used.map(() => '---:').join(' | ')} | ---: |`,
    ...reports.map((report) => `| ${report.label} | ${seconds(report.startedMs)} | ${
      used.map((verdict) => report.counts[verdict] ?? 0).join(' | ')} | ${seconds(report.leftMs)} |`),
  ];
}
