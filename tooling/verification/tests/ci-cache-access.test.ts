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
