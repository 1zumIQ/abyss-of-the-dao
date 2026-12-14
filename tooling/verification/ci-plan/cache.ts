import { createHmac, timingSafeEqual } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { PlanDryRunTask } from './plan.ts';

/**
 * Why the planner accepted or scheduled a task Turbo considered. Only `pr`,
 * `recorded`, `signed` and `local` let a task skip execution.
 *
 * - `pr`: an earlier successful run of this PR recorded the exact task and
 *   hash, and Turbo found its entry.
 * - `recorded`: the same evidence in a current-base candidate, which cannot
 *   read the PR's own Turbo entries. Only the result is reused: a job that
 *   needs the task's outputs restores or rebuilds them.
 * - `absent`: Turbo's metadata query found no entry.
 * - `forced`: `TURBO_FORCE` ignores every entry.
 * - `unverifiable`: no reader or signing key can check the bytes, or the hit
 *   is in a CI runner's own local cache.
 * - `expired`: metadata named an entry whose download returned 404.
 * - `download-error`: the download failed, was truncated or lacked a tag.
 * - `invalid-signature`: the bytes do not match the signature key.
 * - `budget`: the batch's time budget ran out before the check finished.
 */
export type Verdict = 'pr' | 'recorded' | 'signed' | 'local' | 'absent' | 'forced' | 'unverifiable' | 'expired'
  | 'download-error' | 'invalid-signature' | 'budget';
export const verdicts: readonly Verdict[] = ['pr', 'recorded', 'signed', 'local', 'absent', 'forced', 'unverifiable',
  'expired', 'download-error', 'invalid-signature', 'budget'];

export type TurboTask = PlanDryRunTask & {
  hash: string;
  resolvedTaskDefinition: { cache: boolean };
  cache: { source?: string; sha?: string; timeSaved?: number; run?: string };
  verdict?: Verdict;
};

/** The tags an earlier successful run saved, under the key it computed them with. */
export type PreviousResults = Readonly<{ key: string; tags: string }>;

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

/**
 * The PR whose results a run may record and reuse: an ordinary PR run's own
 * merge ref, or the PR a current-base candidate verified before running its
 * code. Trusted and manual runs have none.
 */
export function resultsRef(env: NodeJS.ProcessEnv): string | undefined {
  const ref = env.GITHUB_EVENT_NAME === 'pull_request' ? env.GITHUB_REF
    : env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? env.PR_RESULTS_REF : undefined;
  return ref && /^refs\/pull\/[1-9]\d*\/merge$/u.test(ref) ? ref : undefined;
}

const resultsKey = (pr: string) => new RegExp(`^pr-checks-v2-[A-Za-z0-9]+-[A-Za-z0-9]+-${pr}-[1-9]\\d*-[1-9]\\d*$`, 'u');

/**
 * An ordinary PR run restores its newest results to `RUNNER_TEMP/pr-checks`
 * under `PR_PREVIOUS_KEY`. A candidate downloads up to two run artifacts
 * into `PR_PREVIOUS_RESULTS`, one directory per key. Only keys of this PR
 * count; a missing or unreadable file contributes nothing.
 */
export function previousResults(env: NodeJS.ProcessEnv): PreviousResults[] {
  const pr = resultsRef(env)?.split('/')[2];
  if (!pr) return [];
  const read = (key: string, file: string) => {
    try {
      return resultsKey(pr).test(key) ? [{ key, tags: readFileSync(file, 'utf8') }] : [];
    } catch {
      return [];
    }
  };
  const { PR_PREVIOUS_KEY, PR_PREVIOUS_RESULTS: directory, RUNNER_TEMP } = env;
  if (env.GITHUB_EVENT_NAME === 'pull_request') {
    return PR_PREVIOUS_KEY && RUNNER_TEMP ? read(PR_PREVIOUS_KEY, path.join(RUNNER_TEMP, 'pr-checks')) : [];
  }
  if (!directory) return [];
  try {
    return readdirSync(directory).sort().flatMap((key) => read(key, path.join(directory, key, 'pr-checks')));
  } catch {
    return [];
  }
}

// The immutable key identifies the successful run and attempt. The file
// contains only opaque tags. Recompute each from the current graph, never
// read task names, commands or paths from the previous checkout.
export function planCache(
  env: NodeJS.ProcessEnv, previous: readonly PreviousResults[] = [], request = fetch, budgetMs = verificationBudgetMs,
) {
  const { PR_RESULTS_KEY, DAOYUAN_CI_TOOLCHAIN, TURBO_REMOTE_CACHE_SIGNATURE_KEY: key } = env;
  const ref = resultsRef(env);
  const tag = ref && DAOYUAN_CI_TOOLCHAIN && PR_RESULTS_KEY && key && Buffer.byteLength(key) >= 32
    ? (task: TurboTask, run: string) => createHmac('sha256', key)
      .update(JSON.stringify(['pr-checks-v2', ref, DAOYUAN_CI_TOOLCHAIN, run, task.taskId, task.hash]))
      .digest('hex')
    : undefined;
  // A candidate cannot read the PR's Turbo namespace, so its earlier
  // results can only stand as recorded results.
  const candidate = env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  const canVerify = Boolean(env.TURBO_API && env.TURBO_TEAM && env.TURBO_TOKEN && key && Buffer.byteLength(key) >= 32);
  const saved = previous.map(({ key: run, tags }) => ({ run, tags: new Set(tags.trim().split(/\s+/u)) }));
  const current: string[] = [];
  const reports: BatchReport[] = [];
  const origin = performance.now();
  let reused = 0;

  type Checked = { verdict: Verdict; run?: string };
  async function check(task: TurboTask, signal: AbortSignal): Promise<Checked> {
    const hit = task.cache.status === 'HIT';
    const evidence = tag && (candidate || (hit && task.cache.source === 'REMOTE'))
      ? saved.find(({ run, tags }) => tags.has(tag(task, run)))
      : undefined;
    if (evidence) return { verdict: hit && task.cache.source === 'REMOTE' ? 'pr' : 'recorded', run: evidence.run };
    if (!hit) return { verdict: 'absent' };
    if (task.cache.source === 'LOCAL' && !env.GITHUB_ACTIONS) return { verdict: 'local' };
    if (task.cache.source !== 'REMOTE' || !canVerify) return { verdict: 'unverifiable' };
    if (signal.aborted) return { verdict: 'budget' };
    return { verdict: await signedArtifact(task.hash, env, request, signal)
      .catch((): Verdict => (signal.aborted ? 'budget' : 'download-error')) };
  }

  async function verifyHits(tasks: readonly TurboTask[], label = 'tasks'): Promise<TurboTask[]> {
    const started = performance.now();
    const signal = AbortSignal.timeout(budgetMs);
    const checked = new Map<TurboTask, Checked>();
    await Readable.from(tasks).forEach(async (task: TurboTask) => {
      if (!task.resolvedTaskDefinition?.cache || !/^[a-f0-9]{16}$/u.test(task.hash)) return;
      if (env.TURBO_FORCE === 'true') {
        checked.set(task, { verdict: 'forced' });
        return;
      }
      if (tag) current.push(tag(task, PR_RESULTS_KEY!));
      checked.set(task, await check(task, signal));
    }, { concurrency: 10 });
    const counts: Partial<Record<Verdict, number>> = {};
    for (const { verdict } of checked.values()) counts[verdict] = (counts[verdict] ?? 0) + 1;
    reused += (counts.pr ?? 0) + (counts.recorded ?? 0);
    reports.push({
      label, counts, startedMs: Math.round(started - origin),
      leftMs: Math.max(0, Math.round(budgetMs - (performance.now() - started))),
    });
    return tasks.map((task) => {
      const { verdict, run } = checked.get(task) ?? {};
      if (!verdict) return task;
      if (verdict === 'pr' || verdict === 'recorded') return { ...task, verdict, cache: { status: 'HIT', source: 'PR', run } };
      if (verdict === 'signed' || verdict === 'local') return { ...task, verdict };
      return { ...task, verdict, cache: { status: 'MISS' } };
    });
  }

  // A Ready transition with no new checks can keep using the original entry.
  return {
    verifyHits,
    candidate: () => current.length > reused ? current.join(' ') : '',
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
