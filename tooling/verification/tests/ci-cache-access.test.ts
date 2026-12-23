import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { previousResults } from '../ci-plan/cache.ts';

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

describe('Playwright setup', () => {
  function install(args: string[], fail = '') {
    const pnpm = path.join(dir, 'pnpm');
    writeFileSync(pnpm, `#!/usr/bin/env bash
set -eu
if [[ $3 == install-deps ]]; then
  phase=deps
elif [[ \${PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS:-} == 1 ]]; then
  phase=download
else
  phase=validate
  [[ -f $FAKE/deps && -f $FAKE/download ]] || exit 2
fi
if [[ $phase == "$FAIL" ]]; then exit 3; fi
echo "$*" > "$FAKE/$phase"
`, { mode: 0o755 });
    return spawnSync('bash', ['.github/actions/check-setup/install-browsers.sh', ...args], {
      env: { PATH: `${dir}:${process.env.PATH}`, FAKE: dir, FAIL: fail },
    }).status;
  }

  it.each([['chromium'], ['--only-shell', 'chromium'], ['--only-shell', 'chromium', 'webkit']])(
    'validates the requested browsers after both installs for %s',
    (...args) => {
      expect(install(args)).toBe(0);
      const command = (step: string) => readFileSync(path.join(dir, step), 'utf8').trim();
      expect(command('deps')).toBe(`exec playwright install-deps ${args.filter((arg) => arg !== '--only-shell').join(' ')}`);
      expect(command('download')).toBe(`exec playwright install ${args.join(' ')}`);
      expect(command('validate')).toBe(command('download'));
    },
  );

  it.each(['deps', 'download', 'validate'])('fails the job when %s fails', (phase) => {
    expect(install(['--only-shell', 'chromium'], phase)).toBe(3);
  });
});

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

function runScript(
  file: string, routes: Routes, env: Readonly<Record<string, string>> = {}, args: string[] = [], cwd = process.cwd(),
) {
  writeFileSync(path.join(dir, 'gh'), fakeGh);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'routes.json'), JSON.stringify(routes));
  const files = { output: path.join(dir, 'output'), summary: path.join(dir, 'summary') };
  for (const name of [files.output, files.summary, path.join(dir, 'calls')]) rmSync(name, { force: true });
  const run = spawnSync('bash', [path.resolve(file), ...args], {
    encoding: 'utf8',
    cwd,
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

describe('Promoted results of merged PRs', () => {
  const api = `repos/${repository}`;
  const promoter = (id: number, changes = {}) => ({
    id, path: '.github/workflows/check-promote.yml', event: 'push', head_branch: 'dev-cf', conclusion: 'success',
    head_repository: { full_name: repository }, ...changes,
  });
  const records = (...ids: number[]) => ({ artifacts: ids.map((id) => ({
    name: 'check-promoted-v1', expired: false, workflow_run: { id, head_branch: 'dev-cf' },
  })) });

  it('names the newest records of a successful promoter run on dev-cf', () => {
    const run = runScript('.github/actions/check-setup/promoted.sh', {
      [`${api}/actions/artifacts`]: records(7, 6, 5),
      [`${api}/actions/runs/7`]: promoter(7, { conclusion: null }),
      [`${api}/actions/runs/6`]: promoter(6),
    });
    expect(run.status).toBe(0);
    expect(run.outputs).toEqual({ run: '6' });
    expect(run.calls[0]).toBe(`${api}/actions/artifacts name=check-promoted-v1 per_page=10`);
  });

  it('ignores records that a candidate, a PR, another workflow or a failed run uploaded', () => {
    const run = runScript('.github/actions/check-setup/promoted.sh', {
      [`${api}/actions/artifacts`]: { artifacts: [
        ...records(1, 2, 3).artifacts, { name: 'check-promoted-v1', expired: true, workflow_run: { id: 4, head_branch: 'dev-cf' } },
      ] },
      [`${api}/actions/runs/1`]: promoter(1, { event: 'workflow_dispatch', path: '.github/workflows/check-pr-candidate.yml' }),
      [`${api}/actions/runs/2`]: promoter(2, { path: '.github/workflows/check.yml' }),
      [`${api}/actions/runs/3`]: promoter(3, { conclusion: 'failure' }),
      [`${api}/actions/runs/4`]: promoter(4),
    });
    expect(run.outputs).toEqual({});
    expect(run.stdout).toContain('no successful promoter run has records; none used.');
    const pr = runScript('.github/actions/check-setup/promoted.sh', {
      [`${api}/actions/artifacts`]: { artifacts: [{ name: 'check-promoted-v1', expired: false, workflow_run: { id: 8, head_branch: 'feature/x' } }] },
      [`${api}/actions/runs/8`]: promoter(8),
    });
    expect(pr.outputs).toEqual({});
    const outage = runScript('.github/actions/check-setup/promoted.sh', {});
    expect(outage.status).toBe(0);
    expect(outage.stdout).toContain('lookup failed; none used.');
  });

  describe('after a merge', () => {
    const merge = 'a'.repeat(40);
    const head = 'b'.repeat(40);
    const tree = 'c'.repeat(40);
    const base = 'd'.repeat(40);
    const toolchain = '"Ubuntu 24.04.5 LTS"/X64/v24.24.0/11.29.1';
    const pull = (changes = {}) => ({
      number: 42, merged_at: '2026-12-14T08:00:00Z', merge_commit_sha: merge,
      base: { ref: 'dev-cf', repo: { full_name: repository } },
      head: { ref: 'feature/x', sha: head, repo: { full_name: repository } }, ...changes,
    });
    const native = (id: number, changes = {}) => ({
      id, path: '.github/workflows/check.yml', event: 'pull_request', head_branch: 'feature/x', head_sha: head,
      conclusion: 'success', head_repository: { full_name: repository }, ...changes,
    });
    const candidate = (id: number, changes = {}) => ({
      id, path: '.github/workflows/check-pr-candidate.yml', event: 'workflow_dispatch', head_branch: 'dev-cf',
      head_sha: base, display_title: 'Check PR #42 on current dev-cf', conclusion: 'success',
      head_repository: { full_name: repository }, ...changes,
    });
    // The candidate ran on base; the merge changed these files since.
    const compare = (...files: { filename: string; previous_filename?: string }[]) => ({
      [`${api}/compare/${base}...${merge}`]: { files: [{ filename: 'e2e/wiki.spec.ts' }, ...files] },
    });
    const manifests = (...ids: number[]) => ({ artifacts: ids.map((id) => ({
      name: `check-manifest-v1-${tree}`, expired: false, workflow_run: { id },
    })) });
    // Git only reports the merge commit's tree.
    const select = (routes: Routes) => {
      writeFileSync(path.join(dir, 'git'), `#!/usr/bin/env bash\n[[ "$*" == "rev-parse ${merge}^{tree}" ]] && echo ${tree}\n`);
      chmodSync(path.join(dir, 'git'), 0o755);
      return runScript('.github/actions/check-setup/promote.sh', {
        [`${api}/commits/${merge}/pulls`]: [pull()], [`${api}/actions/artifacts`]: manifests(6, 5), ...routes,
      }, { GITHUB_SHA: merge }, ['select']);
    };

    it("selects the merged PR's successful run or candidate that tested exactly the merged tree", () => {
      const run = select({ [`${api}/actions/runs/6`]: native(6, { head_sha: 'e'.repeat(40) }), [`${api}/actions/runs/5`]: native(5) });
      expect(run.status).toBe(0);
      expect(run.outputs).toEqual({ run: '5', pr: '42', tree });
      expect(run.calls).toContain(`${api}/actions/artifacts name=check-manifest-v1-${tree} per_page=10`);
      expect(select({ [`${api}/actions/runs/6`]: candidate(6), [`${api}/actions/runs/5`]: native(5), ...compare() }).outputs)
        .toEqual({ run: '6', pr: '42', tree });
    });

    it('skips a candidate that ran a different Check workflow than the merged one', () => {
      for (const changed of [
        compare({ filename: '.github/workflows/check.yml' }), compare({ filename: '.github/workflows/check-pr-candidate.yml' }),
        compare({ filename: '.github/workflows/checks.yml', previous_filename: '.github/workflows/check.yml' }),
        { [`${api}/compare/${base}...${merge}`]: { files: Array.from({ length: 300 }, (_, n) => ({ filename: `f${n}` })) } }, {},
      ]) {
        const run = select({ [`${api}/actions/runs/6`]: candidate(6), [`${api}/actions/runs/5`]: native(5), ...changed });
        expect(run.outputs).toEqual({ run: '5', pr: '42', tree });
        expect(run.stdout).toContain('candidate run 6 used a different Check workflow; skipped.');
      }
    });

    it("never promotes another PR's, a failed or a foreign run's manifest", () => {
      for (const changes of [
        { head_branch: 'feature/y' }, { conclusion: 'failure' }, { event: 'push' }, { path: '.github/workflows/audit-nightly.yml' },
        { head_repository: { full_name: 'someone/abyss-of-the-dao' } },
      ]) {
        const run = select({ [`${api}/actions/runs/6`]: native(6, changes), [`${api}/actions/runs/5`]: candidate(5, {
          display_title: 'Check PR #421 on current dev-cf' }) });
        expect(run.outputs).toEqual({});
        expect(run.stdout).toContain(`no successful Check of PR #42 tested tree ${tree.slice(0, 9)}`);
      }
    });

    it('promotes nothing unless exactly one PR into dev-cf was merged as this commit', () => {
      for (const pulls of [
        [], [pull({ merged_at: null })], [pull({ merge_commit_sha: 'f'.repeat(40) })], [pull({ base: { ref: 'main-cf',
          repo: { full_name: repository } } })], [pull({ head: { ref: 'x', sha: head, repo: { full_name: 'someone/x' } } })],
        [pull(), pull({ number: 43 })],
      ]) {
        const run = select({ [`${api}/commits/${merge}/pulls`]: pulls, [`${api}/actions/runs/6`]: native(6) });
        expect(run.outputs).toEqual({});
        expect(run.calls).toEqual([`${api}/commits/${merge}/pulls`]);
      }
    });

    describe('execution evidence', () => {
      const summary = (taskId: string, status: string, exitCode: number) => ({
        taskId, hash: '7e80fc666fd1a47e', cache: { status }, execution: { exitCode },
      });
      const record = (...summaries: unknown[]) => {
        const job = path.join(dir, 'job');
        rmSync(job, { recursive: true, force: true });
        rmSync(path.join(dir, 'check-executed'), { recursive: true, force: true });
        mkdirSync(path.join(job, '.turbo', 'runs'), { recursive: true });
        summaries.forEach((tasks, index) => {
          writeFileSync(path.join(job, '.turbo', 'runs', `${index}.json`), JSON.stringify({ tasks }));
        });
        const run = runScript('.github/actions/check-setup/promote.sh', {}, { RUNNER_TEMP: dir }, ['executed'], job);
        const output = path.join(dir, 'check-executed', 'executed.json');
        return { ...run, evidence: existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : undefined };
      };

      it('names only the tasks that missed the cache and passed in this job', () => {
        const run = record([
          summary('@daoyuan/e2e#test:wiki-pages', 'MISS', 0), summary('@daoyuan/e2e#test:wiki-fixtures', 'HIT', 0),
          summary('@daoyuan/wiki#test:unit', 'MISS', 1),
        ], [summary('@daoyuan/e2e#test:wiki-cross-zone', 'MISS', 0)]);
        expect(run.status).toBe(0);
        expect(run.evidence).toEqual({ version: 1, tasks: [
          ['@daoyuan/e2e#test:wiki-cross-zone', '7e80fc666fd1a47e'], ['@daoyuan/e2e#test:wiki-pages', '7e80fc666fd1a47e'],
        ] });
      });

      it('names nothing without a readable run summary', () => {
        expect(record().evidence).toBeUndefined();
        writeFileSync(path.join(dir, 'job', '.turbo', 'runs', 'broken.json'), '{');
        const broken = runScript('.github/actions/check-setup/promote.sh', {}, { RUNNER_TEMP: dir }, ['executed'], path.join(dir, 'job'));
        expect(broken.status).toBe(0);
        expect(existsSync(path.join(dir, 'check-executed', 'executed.json'))).toBe(false);
      });
    });

    describe('admission', () => {
      const now = 1_800_000_000;
      const pages = ['@daoyuan/e2e#test:wiki-pages', '7e80fc666fd1a47e'];
      const manifest = (changes = {}) => ({
        version: 1, run: 5, revision: 'd'.repeat(40), tree, toolchain, tasks: [pages], ...changes,
      });
      const entry = (pr: number, promotedAt: number) => ({ pr, merge: 'f'.repeat(40), tree, run: 1, toolchain, tasks: [], promotedAt });
      const admit = (contents: unknown, previous?: unknown, env = {}, executed: unknown[][] = [[pages]]) => {
        const files = { manifest: path.join(dir, 'check-manifest.json'), previous: path.join(dir, 'previous.json') };
        writeFileSync(files.manifest, JSON.stringify(contents));
        rmSync(files.previous, { force: true });
        if (previous !== undefined) writeFileSync(files.previous, JSON.stringify(previous));
        rmSync(path.join(dir, 'check-promoted'), { recursive: true, force: true });
        rmSync(path.join(dir, 'executed'), { recursive: true, force: true });
        executed.forEach((tasks, index) => {
          mkdirSync(path.join(dir, 'executed', `check-executed-v1-${index}`), { recursive: true });
          writeFileSync(path.join(dir, 'executed', `check-executed-v1-${index}`, 'executed.json'), JSON.stringify({ version: 1, tasks }));
        });
        const run = runScript('.github/actions/check-setup/promote.sh', {}, {
          GITHUB_SHA: merge, RUNNER_TEMP: dir, PROMOTION_PR: '42', PROMOTION_RUN: '5', PROMOTION_TREE: tree,
          PROMOTION_MANIFEST: files.manifest, PROMOTION_EXECUTED: path.join(dir, 'executed'),
          DAOYUAN_PROMOTION_NOW: String(now), ...env,
          ...(previous === undefined ? {} : { PROMOTION_PREVIOUS: files.previous }),
        }, ['admit']);
        const output = path.join(dir, 'check-promoted', 'promoted.json');
        return { ...run, state: existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : undefined };
      };

      it("adds the PR's tasks to the records and drops its older entry and expired merges", () => {
        const run = admit(manifest(), { version: 1, entries: [entry(42, now - 60), entry(41, now - 3600), entry(40, now - 169 * 3600)] });
        expect(run.outputs).toEqual({ promoted: 'true' });
        expect(run.state).toEqual({ version: 1, entries: [entry(41, now - 3600), {
          pr: 42, merge, tree, run: 5, toolchain, tasks: manifest().tasks, promotedAt: now,
        }] });
        expect(admit(manifest()).state.entries).toHaveLength(1);
      });

      it('promotes nothing from a mismatched or malformed manifest, or without the previous records', () => {
        for (const changes of [
          { run: 6 }, { tree: 'e'.repeat(40) }, { version: 2 }, { toolchain: '' }, { tasks: [] },
          { tasks: [['wiki pages', '7e80fc666fd1a47e']] }, { tasks: [['@daoyuan/e2e#test:wiki-pages', 'ABC']] },
        ]) {
          const run = admit(manifest(changes));
          expect(run.outputs).toEqual({});
          expect(run.state).toBeUndefined();
        }
        const missing = admit(manifest(), undefined, { PROMOTION_PREVIOUS: path.join(dir, 'missing.json') });
        expect(missing.state).toBeUndefined();
        expect(missing.stdout).toContain('previous records unavailable');
        expect(admit(manifest(), undefined, { PROMOTION_PR: '' }).state).toBeUndefined();
      });

      it('promotes only the tasks that a Full job ran, not those the planner missed and the job restored', () => {
        const fixtures = ['@daoyuan/e2e#test:wiki-fixtures', '0123456789abcdef'];
        const crossZone = ['@daoyuan/e2e#test:wiki-cross-zone', 'fedcba9876543210'];
        const planned = manifest({ tasks: [crossZone, fixtures, pages] });
        // Wiki fixtures was a planner miss that its job restored; another job ran the rest.
        const run = admit(planned, undefined, {}, [[pages], [crossZone, ['@daoyuan/wiki#test:unit', '1111111111111111']]]);
        expect(run.state.entries[0].tasks).toEqual([crossZone, pages]);
        for (const executed of [[], [[]], [[[pages[0], '0000000000000000']]]]) {
          const none = admit(planned, undefined, {}, executed);
          expect(none.outputs).toEqual({});
          expect(none.state).toBeUndefined();
        }
      });
    });
  });
});

// A lookup that finds nothing is an ordinary miss, so a name changed on one
// side only would silently stop result reuse. These tests read both sides from
// the files, run the reader where it is a script, and compare the two.
describe('Names that one Check workflow or script writes and another reads', () => {
  type Step = { name?: string; id?: string; uses?: string; with?: Record<string, string>; env?: Record<string, string> };
  type Workflow = { 'run-name'?: string; jobs?: Record<string, { steps?: Step[] }>; runs?: { steps: Step[] } };
  const read = (file: string): Workflow => parse(readFileSync(`.github/${file}`, 'utf8'));
  const check = read('workflows/check.yml');
  const caller = read('workflows/check-pr-candidate.yml');
  const promote = read('workflows/check-promote.yml');
  const setup = read('actions/check-setup/action.yml');
  const step = (workflow: Workflow, name: string): Step => {
    const found = [...Object.values(workflow.jobs ?? {}), ...(workflow.runs ? [workflow.runs] : [])]
      .flatMap(({ steps }) => steps ?? []).filter((candidate) => candidate.name === name);
    if (found.length !== 1) throw new Error(`Expected one step named "${name}", found ${found.length}`);
    return found[0]!;
  };

  /** Fills a value's expressions from `context`: a name, `format(…)`, or a choice between two literals. */
  function evaluate(value: string | undefined, context: Readonly<Record<string, string>>): string {
    if (value === undefined) throw new Error('The step no longer has this value');
    const lookup = (name: string) => {
      const known = context[name];
      if (known === undefined) throw new Error(`No value for the expression ${name}`);
      return known;
    };
    return value.trim().replaceAll(/\$\{\{([\s\S]*?)\}\}/gu, (_, source: string) => {
      const expression = source.trim().replaceAll(/\s+/gu, ' ');
      const format = /format\('([^']*)', ([^)]*)\)/u.exec(expression);
      if (format) {
        const values = format[2]!.split(',').map((name) => lookup(name.trim()));
        return format[1]!.replaceAll(/\{(\d+)\}/gu, (_placeholder, index: string) => values[Number(index)]!);
      }
      const choice = /^(\S+) == '([^']*)' && '([^']*)' \|\| '([^']*)'$/u.exec(expression);
      return choice ? (lookup(choice[1]!) === choice[2] ? choice[3]! : choice[4]!) : lookup(expression);
    });
  }

  const api = `repos/${repository}`;
  const runner = { 'runner.os': 'Linux', 'runner.arch': 'X64' };
  const title = (workflow: Workflow, pr: string) => evaluate(workflow['run-name'], { 'inputs.candidate_pr': pr });
  /** The key an ordinary PR run saves its results under. */
  const nativeKey = (pr: string, run: string) => evaluate(step(check, 'Restore signed results for this PR').with?.key,
    { ...runner, 'github.event.number': pr, 'github.run_id': run, 'github.run_attempt': '1' });
  /** The key a current-base candidate names its results after. */
  const candidateKey = (pr: string, run: string) => evaluate(step(check, "Name this run's PR results").env?.KEY,
    { ...runner, 'inputs.candidate_pr': pr, 'github.run_id': run, 'github.run_attempt': '1' });
  /** The artifact name a lookup script asks GitHub for. */
  const queriedName = (file: string, args: string[] = [], env = {}, routes: Routes = {}) => {
    const names = runScript(file, routes, env, args).calls.flatMap((call) => / name=(\S+)/u.exec(call)?.[1] ?? []);
    expect(names).toHaveLength(1);
    return names[0];
  };

  it("restores, finds and accepts a PR's results under the key that PR runs and candidates save", () => {
    const [native, candidate] = [nativeKey('42', '20'), candidateKey('42', '31')];
    for (const [name, field] of [['Save signed results for this PR', 'key'], ["Publish signed results for this PR's candidates", 'name']] as const) {
      expect(evaluate(step(check, name).with?.[field], { 'needs.plan.outputs.results-key': native })).toBe(native);
    }

    const prefix = evaluate(step(check, 'Restore signed results for this PR').with?.['restore-keys'],
      { ...runner, 'github.event.number': '42' });
    expect(native.startsWith(prefix)).toBe(true);
    expect(nativeKey('421', '20').startsWith(prefix)).toBe(false);

    const finished = { conclusion: 'success', head_repository: { full_name: repository } };
    const artifact = (name: string) => ({ artifacts: [{ name, expired: false }] });
    expect(runScript('.github/actions/check-candidate/results.sh', {
      [`${api}/pulls/42`]: { state: 'open', head: { ref: 'feature/x', repo: { full_name: repository } },
        base: { ref: 'dev-cf', repo: { full_name: repository } } },
      [`${api}/actions/workflows/check.yml/runs`]: { workflow_runs: [
        { ...finished, id: 20, event: 'pull_request', path: '.github/workflows/check.yml', head_branch: 'feature/x' },
      ] },
      [`${api}/actions/workflows/check-pr-candidate.yml/runs`]: { workflow_runs: [{
        ...finished, id: 31, event: 'workflow_dispatch', path: '.github/workflows/check-pr-candidate.yml',
        head_branch: 'dev-cf', display_title: title(caller, '42'),
      }] },
      [`${api}/actions/runs/20/artifacts`]: artifact(native),
      [`${api}/actions/runs/31/artifacts`]: artifact(candidate),
    }, { CANDIDATE_PR: '42' }).outputs).toEqual({
      'pr-run': '20', 'pr-name': native, 'candidate-run': '31', 'candidate-name': candidate,
    });

    writeFileSync(path.join(dir, 'pr-checks'), 'tags');
    expect(previousResults({ GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/42/merge', RUNNER_TEMP: dir,
      PR_PREVIOUS_KEY: native })).toEqual([{ key: native, tags: 'tags' }]);
    const downloads = path.join(dir, 'pr-results');
    for (const key of [native, candidate]) {
      mkdirSync(path.join(downloads, key), { recursive: true });
      writeFileSync(path.join(downloads, key, 'pr-checks'), key);
    }
    expect(previousResults({ GITHUB_EVENT_NAME: 'workflow_dispatch', PR_RESULTS_REF: 'refs/pull/42/merge',
      PR_PREVIOUS_RESULTS: downloads })).toEqual([native, candidate].map((key) => ({ key, tags: key })));
  });

  it('looks up and downloads the records under the name the promoter publishes', () => {
    const published = evaluate(step(promote, 'Publish the records').with?.name, {});
    expect(queriedName('.github/actions/check-setup/promoted.sh')).toBe(published);
    expect(evaluate(step(check, 'Download promoted results').with?.name, {})).toBe(published);
    expect(evaluate(step(promote, 'Download the previous records').with?.name, {})).toBe(published);
  });

  it("looks up and downloads a merged PR's evidence under the names its Check publishes", () => {
    const [merge, tree] = ['a'.repeat(40), 'c'.repeat(40)];
    const published = evaluate(step(check, "Publish this run's Full results for promotion").with?.name,
      { 'needs.plan.outputs.tree': tree });
    writeFileSync(path.join(dir, 'git'), `#!/usr/bin/env bash\necho ${tree}\n`);
    chmodSync(path.join(dir, 'git'), 0o755);
    const pull = { number: 42, merged_at: '2026-12-14T08:00:00Z', merge_commit_sha: merge,
      base: { ref: 'dev-cf', repo: { full_name: repository } },
      head: { ref: 'feature/x', sha: 'b'.repeat(40), repo: { full_name: repository } } };
    expect(queriedName('.github/actions/check-setup/promote.sh', ['select'], { GITHUB_SHA: merge },
      { [`${api}/commits/${merge}/pulls`]: [pull] })).toBe(published);
    expect(evaluate(step(promote, "Download the merged PR's manifest").with?.name, { 'steps.select.outputs.tree': tree }))
      .toBe(published);

    const pattern = evaluate(step(promote, 'Download the tasks that its Full jobs ran').with?.pattern, {});
    for (const index of ['0', '11']) {
      const executed = evaluate(step(check, 'Publish the tasks that ran here').with?.name, { 'strategy.job-index': index });
      expect(path.matchesGlob(executed, pattern), executed).toBe(true);
    }
    expect(path.matchesGlob(published, pattern)).toBe(false);
  });

  it('looks up the warmup marker under the name an upgraded push publishes', () => {
    const published = evaluate(step(check, 'Mark this push as the daily Full warmup').with?.name, {});
    expect(queriedName('.github/actions/check-setup/warmup.sh', [], {},
      { [`${api}/actions/workflows/check.yml/runs`]: { workflow_runs: [] } })).toBe(published);
  });

  it("recognizes a candidate run by the title its workflow gives it, and only for that PR", () => {
    expect(title(check, '42')).toBe(title(caller, '42'));
    const [merge, tree, base] = ['a'.repeat(40), 'c'.repeat(40), 'd'.repeat(40)];
    writeFileSync(path.join(dir, 'git'), `#!/usr/bin/env bash\necho ${tree}\n`);
    chmodSync(path.join(dir, 'git'), 0o755);
    const select = (titled: string) => runScript('.github/actions/check-setup/promote.sh', {
      [`${api}/commits/${merge}/pulls`]: [{ number: 42, merged_at: '2026-12-14T08:00:00Z', merge_commit_sha: merge,
        base: { ref: 'dev-cf', repo: { full_name: repository } },
        head: { ref: 'feature/x', sha: 'b'.repeat(40), repo: { full_name: repository } } }],
      [`${api}/actions/artifacts`]: { artifacts: [{ expired: false, workflow_run: { id: 6 } }] },
      [`${api}/actions/runs/6`]: { path: '.github/workflows/check-pr-candidate.yml', event: 'workflow_dispatch',
        head_branch: 'dev-cf', head_sha: base, display_title: title(caller, titled), conclusion: 'success',
        head_repository: { full_name: repository } },
      [`${api}/compare/${base}...${merge}`]: { files: [] },
    }, { GITHUB_SHA: merge }, ['select']).outputs;
    expect(select('42')).toEqual({ run: '6', pr: '42', tree });
    expect(select('421')).toEqual({});
  });

  it('checks for the pnpm store under the key that Check setup saves', () => {
    const context = { ...runner, "hashFiles('pnpm-lock.yaml')": 'lockfile' };
    const lookup = evaluate(step(check, 'Check for a warm workspace store').with?.key, context);
    const store = step(setup, 'Restore the pnpm store').with;
    expect(evaluate(store?.key, { ...context, 'inputs.plan-only': 'false' })).toBe(lookup);
    expect(lookup.startsWith(evaluate(store?.['restore-keys'], { ...context, 'inputs.plan-only': 'false' }))).toBe(true);
    expect(evaluate(store?.key, { ...context, 'inputs.plan-only': 'true' })).not.toBe(lookup);
    expect(evaluate(step(setup, 'Save the pnpm store').with?.key, { 'steps.store.outputs.cache-primary-key': lookup })).toBe(lookup);
  });
});
