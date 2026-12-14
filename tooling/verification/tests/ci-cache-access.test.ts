import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = path.resolve('.github/actions/check-setup/pr-cache.sh');

// A curl stand-in that answers each endpoint from a queue of "status body"
// lines and logs which credential each request carried. Status 000 is a
// timeout. DELAY makes every exchange take that many seconds. `@{` stands for
// the shell's `${`, which a template literal would interpolate.
const fakeCurl = String.raw`#!/usr/bin/env bash
out='' url=''
auth=''
while (($#)); do
  case $1 in
    -o) out=$2; shift ;;
    -w|--max-time|-X) shift ;;
    -H) [[ $2 == Authorization:* ]] && auth=$2; shift ;;
    -*) ;;
    *) url=$1 ;;
  esac
  shift
done
if [[ $url == *audience=daoyuan-turbo-cache ]]; then kind=identity; else kind=exchange; fi
count=$(( $(cat "$FAKE/$kind.count" 2>/dev/null || echo 0) + 1 ))
echo "$count" > "$FAKE/$kind.count"
echo "$kind $auth" >> "$FAKE/calls"
line=$(sed -n "@{count}p" "$FAKE/$kind")
[[ -n $line ]] || line=$(tail -n 1 "$FAKE/$kind")
status=@{line%% *} body=@{line#* }
[[ $kind == exchange && -n @{DELAY:-} ]] && sleep "$DELAY"
if [[ $status == 000 ]]; then echo 'curl: (28) timed out' >&2; exit 28; fi
printf '%s' "$body" > "$out"
printf '%s' "$status"
`.replaceAll('@{', '${');

const identity = (n: number) => `200 {"value":"identity-secret-${n}"}`;
const issued = '200 {"token":"pr.token-value_1"}';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'pr-cache-'));
  writeFileSync(path.join(dir, 'curl'), fakeCurl);
  chmodSync(path.join(dir, 'curl'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function authorize(
  responses: { identity?: string[]; exchange?: string[] },
  env: Readonly<Record<string, string>> = {},
) {
  writeFileSync(path.join(dir, 'identity'), (responses.identity ?? [1, 2, 3].map(identity)).join('\n') + '\n');
  writeFileSync(path.join(dir, 'exchange'), (responses.exchange ?? [issued]).join('\n') + '\n');
  const files = { env: path.join(dir, 'github-env'), summary: path.join(dir, 'summary') };
  const run = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      FAKE: dir,
      RUNNER_TEMP: dir,
      GITHUB_ENV: files.env,
      GITHUB_STEP_SUMMARY: files.summary,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_REPOSITORY: '1zumIQ/abyss-of-the-dao',
      PR_HEAD_REPOSITORY: '1zumIQ/abyss-of-the-dao',
      ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.internal.example/token?api-version=2',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-secret',
      TURBO_API: 'https://cache.internal.example/',
      TURBO_TOKEN: 'reader-secret',
      TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'signature-secret',
      TURBO_CACHE: 'local:rw,remote:r',
      DAOYUAN_PR_CACHE_RETRY_DELAY: '0',
      ...env,
    },
  });
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const calls = read(path.join(dir, 'calls')).trim().split('\n').filter(Boolean);
  return { ...run, githubEnv: read(files.env), summary: read(files.summary), calls };
}

describe('PR cache authorization in Check setup', () => {
  it('switches to PR-scoped writes and reports the attempt without leaking credentials', () => {
    const run = authorize({});
    expect(run.status).toBe(0);
    expect(run.githubEnv).toBe('TURBO_TOKEN=pr.token-value_1\nTURBO_CACHE=local:rw,remote:rw\n');
    expect(run.stdout).toContain('authorized after 1 attempt(s); cache mode local:rw,remote:rw');
    expect(run.stdout.split('\n').filter((line) => line.includes('pr.token-value_1')))
      .toEqual(['::add-mask::pr.token-value_1']);
    for (const secret of ['identity-secret', 'request-secret', 'reader-secret', 'signature-secret', 'internal.example']) {
      expect(run.stdout + run.stderr).not.toContain(secret);
    }
    expect(run.calls).toEqual(['identity Authorization: Bearer request-secret', 'exchange Authorization: Bearer identity-secret-1']);
  });

  it.each([
    ['a Worker outage', ['503 {}', issued]],
    ['a timed-out exchange', ['000', issued]],
    ['an identity the Worker rejected once', ['401 {}', issued]],
  ])('recovers from %s with a fresh identity', (_, exchange) => {
    const run = authorize({ exchange });
    expect(run.githubEnv).toContain('TURBO_CACHE=local:rw,remote:rw');
    expect(run.stdout).toContain('authorized after 2 attempt(s)');
    expect(run.calls.filter((call) => call.startsWith('exchange'))).toEqual([
      'exchange Authorization: Bearer identity-secret-1', 'exchange Authorization: Bearer identity-secret-2',
    ]);
  });

  it('recovers from a GitHub identity timeout', () => {
    const run = authorize({ identity: ['000', identity(1)] });
    expect(run.stdout).toContain('authorized after 2 attempt(s)');
  });

  it.each([
    ['persistent outages until the attempt limit', ['503 {}'], 'exchange with HTTP 503 after 3 attempt(s)'],
    ['a repeated 401', ['401 {}'], 'exchange with HTTP 401 after 2 attempt(s)'],
    ['a denied pull request', ['403 {}'], 'exchange with HTTP 403 after 1 attempt(s)'],
    ['a malformed token', ['200 {"token":"has spaces"}'], 'response with HTTP 200 after 1 attempt(s)'],
  ])('keeps the read-only configuration after %s', (_, exchange, failure) => {
    const run = authorize({ exchange });
    expect(run.status).toBe(0);
    expect(run.githubEnv).toBe('');
    expect(run.stdout).toContain(`::warning::PR cache unavailable (failed at ${failure}). Continuing with cache mode local:rw,remote:r.`);
    expect(run.summary).toContain(`failed at ${failure}`);
  });

  it('stops retrying when the time budget cannot fit another attempt', () => {
    const run = authorize({ exchange: ['503 {}'] }, { DELAY: '2', DAOYUAN_PR_CACHE_BUDGET_SECONDS: '6' });
    expect(run.stdout).toContain('failed at exchange with HTTP 503 after 1 attempt(s), retry budget exhausted');
  });

  it.each([
    ['a trusted or candidate run', { GITHUB_EVENT_NAME: 'workflow_dispatch' }, 'not a pull request'],
    ['a fork', { PR_HEAD_REPOSITORY: 'someone/abyss-of-the-dao' }, 'fork pull request'],
    ['a run without cache secrets', { TURBO_TOKEN: '', TURBO_CACHE: 'local:rw' }, 'cache secrets unavailable'],
    ['a job without id-token permission', { ACTIONS_ID_TOKEN_REQUEST_URL: '' }, 'no id-token permission'],
  ])('never requests a PR token for %s', (_, env, reason) => {
    const run = authorize({}, env);
    expect(run.calls).toEqual([]);
    expect(run.githubEnv).toBe('');
    expect(run.stdout).toContain(`skipped, ${reason}`);
    expect(run.stdout).not.toContain('::warning::');
  });
});

// A gh stand-in that answers `gh api` from routes keyed by path without the
// query string, logs each call with its fields, and fails on unknown paths.
const fakeGh = String.raw`#!/usr/bin/env bash
path='' fields=''
while (($#)); do
  case $1 in
    api) ;;
    -X) shift ;;
    -f) fields+=" $2"; shift ;;
    *) path=$1 ;;
  esac
  shift
done
echo "@{path}@{fields}" >> "$FAKE/calls"
key=@{path%%\?*}
jq -e --arg key "$key" 'has($key)' "$FAKE/routes.json" > /dev/null || exit 1
jq -c --arg key "$key" '.[$key]' "$FAKE/routes.json"
`.replaceAll('@{', '${');

const repository = '1zumIQ/abyss-of-the-dao';
type Routes = Record<string, unknown>;

function runScript(file: string, routes: Routes, env: Readonly<Record<string, string>> = {}) {
  writeFileSync(path.join(dir, 'gh'), fakeGh);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'routes.json'), JSON.stringify(routes));
  const files = { output: path.join(dir, 'output'), summary: path.join(dir, 'summary') };
  for (const name of [files.output, files.summary, path.join(dir, 'calls')]) rmSync(name, { force: true });
  const run = spawnSync('bash', [path.resolve(file)], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`, FAKE: dir, GH_TOKEN: 'github-secret', GITHUB_REPOSITORY: repository,
      GITHUB_OUTPUT: files.output, GITHUB_STEP_SUMMARY: files.summary, RUNNER_OS: 'Linux', RUNNER_ARCH: 'X64',
      ...env,
    },
  });
  const read = (name: string) => (existsSync(name) ? readFileSync(name, 'utf8') : '');
  const outputs = Object.fromEntries(read(files.output).trim().split('\n').filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  return { ...run, outputs, summary: read(files.summary), calls: read(path.join(dir, 'calls')).trim().split('\n') };
}

describe("A candidate's search for its PR's earlier results", () => {
  const api = `repos/${repository}`;
  const pull = { state: 'open', head: { ref: 'feature/x', repo: { full_name: repository } },
    base: { ref: 'dev-cf', repo: { full_name: repository } } };
  const native = (id: number, changes = {}) => ({
    id, event: 'pull_request', path: '.github/workflows/check.yml', head_branch: 'feature/x', conclusion: 'success',
    head_repository: { full_name: repository }, pull_requests: [{ number: 42 }], ...changes,
  });
  const candidate = (id: number, changes = {}) => ({
    id, event: 'workflow_dispatch', path: '.github/workflows/check-pr-candidate.yml', head_branch: 'dev-cf',
    conclusion: 'success', head_repository: { full_name: repository }, display_title: 'Check PR #42 on current dev-cf',
    ...changes,
  });
  const artifacts = (...names: string[]) => ({ artifacts: names.map((name) => ({ name, expired: false })) });
  const routes = (changes: Routes = {}): Routes => ({
    [`${api}/pulls/42`]: pull,
    [`${api}/actions/workflows/check.yml/runs`]: { workflow_runs: [native(30), native(20)] },
    [`${api}/actions/workflows/check-pr-candidate.yml/runs`]: { workflow_runs: [candidate(31), candidate(21)] },
    [`${api}/actions/runs/30/artifacts`]: artifacts(),
    [`${api}/actions/runs/20/artifacts`]: artifacts('pr-checks-v2-Linux-X64-42-20-1', 'pr-checks-v2-Linux-X64-42-20-2'),
    [`${api}/actions/runs/31/artifacts`]: artifacts('pr-checks-v2-Linux-X64-42-31-1'),
    [`${api}/actions/runs/21/artifacts`]: artifacts('pr-checks-v2-Linux-X64-42-21-1'),
    ...changes,
  });
  const find = (changes: Routes = {}, env = {}) => runScript('.github/actions/check-candidate/results.sh',
    routes(changes), { CANDIDATE_PR: '42', GITHUB_RUN_ID: '99', ...env });

  it("names the newest attempt's results of the newest PR run and candidate that published them", () => {
    const run = find();
    expect(run.status).toBe(0);
    expect(run.outputs).toEqual({
      'pr-run': '20', 'pr-name': 'pr-checks-v2-Linux-X64-42-20-2',
      'candidate-run': '31', 'candidate-name': 'pr-checks-v2-Linux-X64-42-31-1',
    });
    expect(run.calls).toContain(`${api}/actions/workflows/check.yml/runs event=pull_request status=success branch=feature/x per_page=20`);
    expect(run.stdout + run.stderr).not.toContain('github-secret');
  });

  it('ignores runs and artifacts of other PRs, branches, workflows, platforms and failed or expired results', () => {
    const run = find({
      [`${api}/actions/workflows/check.yml/runs`]: { workflow_runs: [
        native(1, { pull_requests: [{ number: 43 }] }), native(2, { head_branch: 'feature/y' }),
        native(3, { event: 'push' }), native(4, { conclusion: 'failure' }), native(5, { path: '.github/workflows/other.yml' }),
        native(6, { head_repository: { full_name: 'someone/abyss-of-the-dao' } }), native(99), native(7),
      ] },
      [`${api}/actions/workflows/check-pr-candidate.yml/runs`]: { workflow_runs: [
        candidate(8, { display_title: 'Check PR #421 on current dev-cf' }), candidate(9, { head_branch: 'feature/x' }),
      ] },
      ...Object.fromEntries([1, 2, 3, 4, 5, 6, 8, 9, 99].map((id) => [
        `${api}/actions/runs/${id}/artifacts`, artifacts(`pr-checks-v2-Linux-X64-42-${id}-1`),
      ])),
      [`${api}/actions/runs/7/artifacts`]: { artifacts: [
        { name: 'pr-checks-v2-Linux-X64-43-7-1', expired: false }, { name: 'pr-checks-v2-Linux-ARM64-42-7-1', expired: false },
        { name: 'pr-checks-v2-Linux-X64-42-7-1', expired: true }, { name: 'pr-checks-v2-Linux-X64-42-7-1x', expired: false },
      ] },
    });
    expect(run.outputs).toEqual({});
    expect(run.stdout).toContain('no successful pr run of PR #42 has results.');
    expect(run.stdout).toContain('no successful candidate run of PR #42 has results.');
  });

  it('reuses nothing for a closed, foreign or retargeted PR, or when GitHub fails', () => {
    for (const changes of [
      { [`${api}/pulls/42`]: { ...pull, state: 'closed' } },
      { [`${api}/pulls/42`]: { ...pull, head: { ...pull.head, repo: { full_name: 'someone/abyss-of-the-dao' } } } },
      { [`${api}/pulls/42`]: { ...pull, base: { ...pull.base, ref: 'main-cf' } } },
    ]) {
      const run = find(changes);
      expect(run.status).toBe(0);
      expect(run.outputs).toEqual({});
      expect(run.calls).toEqual([`${api}/pulls/42`]);
    }
    const outage = find({ [`${api}/actions/workflows/check.yml/runs`]: undefined });
    expect(outage.status).toBe(0);
    expect(outage.stdout).toContain('pr lookup failed; none reused from it.');
    expect(outage.outputs['candidate-name']).toBe('pr-checks-v2-Linux-X64-42-31-1');
    expect(find({}, { CANDIDATE_PR: '42 ' }).outputs).toEqual({});
  });
});

describe('The daily Full warmup check', () => {
  const api = `repos/${repository}`;
  const now = Date.parse('2026-12-14T12:00:00Z') / 1000;
  const hoursAgo = (hours: number) => new Date((now - hours * 3600) * 1000).toISOString().replace('.000', '');
  const run = (id: number, hours: number, changes = {}) => ({
    id, event: 'schedule', path: '.github/workflows/check.yml', head_branch: 'dev-cf', head_sha: `${id}`.padEnd(40, 'a'),
    status: 'completed', conclusion: 'success', run_started_at: hoursAgo(hours), ...changes,
  });
  const marker = (id: number) => ({ name: 'check-full-warmup', expired: false, workflow_run: { id, head_branch: 'dev-cf' } });
  const check = (scheduled: unknown[], markers: { artifact: unknown; run?: unknown }[] = [], env = {}) => runScript(
    '.github/actions/check-setup/warmup.sh',
    {
      [`${api}/actions/workflows/check.yml/runs`]: { workflow_runs: scheduled },
      [`${api}/actions/artifacts`]: { artifacts: markers.map(({ artifact }) => artifact) },
      ...Object.fromEntries(markers.filter((entry) => entry.run).map((entry) => [
        `${api}/actions/runs/${(entry.run as { id: number }).id}`, entry.run,
      ])),
    },
    { DAOYUAN_WARMUP_NOW: String(now), GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/dev-cf', ...env },
  );

  it('reports the newest successful warmup and leaves a push Fast within the grace period', () => {
    const result = check([run(3, 2, { conclusion: 'failure' }), run(2, 20.5), run(1, 44)]);
    expect(result.status).toBe(0);
    expect(result.summary).toContain('Daily Full warmup: run 2 on `2aaaaaaaa`, started 20.5 h ago.');
    expect(result.outputs).toEqual({});
    expect(result.stdout).not.toContain('::warning::');
    expect(result.calls[0]).toBe(`${api}/actions/workflows/check.yml/runs event=schedule branch=dev-cf per_page=10`);
  });

  it('runs one dev-cf push as Full once the warmup is overdue, and only a push', () => {
    const overdue = check([run(1, 27)]);
    expect(overdue.outputs).toEqual({ full: 'true' });
    expect(overdue.stdout).toContain('::warning::The daily Full warmup is overdue (more than 26 h).');
    expect(overdue.summary).toContain('started 27.0 h ago. Overdue after 26 h. This push runs Full in its place.');
    expect(check([]).outputs).toEqual({ full: 'true' });
    expect(check([run(1, 27)], [], { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/42/merge' }).outputs).toEqual({});
    expect(check([run(1, 27)], [], { GITHUB_REF: 'refs/heads/claude/ci' }).outputs).toEqual({});
  });

  it('counts a recovered push as the warmup and never duplicates a queued or running schedule', () => {
    const recovered = check([run(1, 30)], [{ artifact: marker(5), run: run(5, 3, { event: 'push' }) }]);
    expect(recovered.outputs).toEqual({});
    expect(recovered.summary).toContain('run 5 on `5aaaaaaaa`, started 3.0 h ago.');
    const pending = check([run(2, 0.1, { status: 'in_progress', conclusion: null }), run(1, 30)]);
    expect(pending.outputs).toEqual({});
    expect(pending.summary).toContain('A scheduled Check is queued or running.');
  });

  it('ignores a marker that a candidate, a PR or a failed push uploaded', () => {
    for (const changes of [
      { event: 'workflow_dispatch', path: '.github/workflows/check-pr-candidate.yml' },
      { event: 'pull_request', head_branch: 'feature/x' }, { event: 'push', conclusion: 'failure' },
    ]) {
      expect(check([run(1, 30)], [{ artifact: marker(5), run: run(5, 1, changes) }]).outputs).toEqual({ full: 'true' });
    }
  });

  it('reports an unknown age without upgrading the push when GitHub fails', () => {
    const result = runScript('.github/actions/check-setup/warmup.sh', {},
      { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/dev-cf' });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({});
    expect(result.summary).toContain('Daily Full warmup: unknown (GitHub API lookup failed).');
  });
});
