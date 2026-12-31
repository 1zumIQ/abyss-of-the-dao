import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const scripts = 'tooling/agent-environment';

function createCheckout(...files: string[]) {
  const cwd = mkdtempSync(resolve(tmpdir(), 'daoyuan checkout-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { HOME: cwd, PATH: `${cwd}:${process.env.PATH}`, GIT_ALLOW_PROTOCOL: 'file' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  mkdirSync(resolve(cwd, scripts), { recursive: true });
  for (const file of ['common.sh', ...files]) {
    copyFileSync(resolve(root, scripts, file), resolve(cwd, scripts, file));
  }
  return { cwd, env, git };
}

describe('third-party worktree setup', () => {
  it.each(['checkout', 'branch'])('clones locally and falls back per repository for a missing %s', (missing) => {
    const { cwd, env, git } = createCheckout('third-party.sh');
    const linked = resolve(cwd, 'linked');
    const runner = 'third-party/JS-Slash-Runner';
    const tavern = 'third-party/SillyTavern';
    writeFileSync(resolve(cwd, 'fixture.txt'), 'committed');
    git('add', scripts, 'fixture.txt');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Fixture');
    git('worktree', 'add', '-q', '--detach', linked);
    git('clone', '-q', '.', runner);
    git('-C', runner, 'switch', '-qc', 'local-work');
    writeFileSync(resolve(cwd, runner, 'fixture.txt'), 'local edits');

    // Only the Tavern remote is reachable. Its release branch exists only upstream.
    if (missing === 'branch') git('clone', '-q', '.', tavern);
    git('branch', 'release');
    const config = resolve(cwd, '.gitconfig');
    git('config', '--file', config, `url.${cwd}.insteadOf`, 'https://github.com/SillyTavern/SillyTavern.git');
    git('config', '--file', config, 'clone.defaultRemoteName', 'upstream');
    execFileSync('bash', [`${scripts}/third-party.sh`, '--test-fixtures'], { cwd: linked, env, stdio: 'pipe' });

    const local = resolve(linked, runner);
    expect(git('-C', local, 'remote', 'get-url', 'origin')).toBe('https://github.com/N0VI028/JS-Slash-Runner.git');
    expect(git('-C', local, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/main');
    expect(readFileSync(resolve(local, 'fixture.txt'), 'utf8')).toBe('committed');
    expect(readFileSync(resolve(cwd, runner, 'fixture.txt'), 'utf8')).toBe('local edits');
    expect(git('-C', resolve(linked, tavern), 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/release');
  });
});

describe('cloud session startup', () => {
  it('reuses an installed snapshot until the lockfile changes', () => {
    const { cwd, env } = createCheckout('bootstrap.sh', 'lfs.sh', 'claude-session-start.sh');
    mkdirSync(resolve(cwd, 'e2e'));
    for (const file of ['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json', 'e2e/package.json']) {
      writeFileSync(resolve(cwd, file), '{}');
    }

    // Exercise the actual hook and markers without a package registry or toolchain downloads.
    writeFileSync(resolve(cwd, 'corepack'), `#!/bin/sh
set -eu
case "$2" in
  install)
    mkdir -p node_modules/.bin
    touch node_modules/.modules.yaml node_modules/.bin/tsx node_modules/.bin/node
    chmod +x node_modules/.bin/*
    cat pnpm-lock.yaml >> installs
    ;;
  verify:runtime) ;;
  exec) test "$3" = tsx ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
    const start = () => execFileSync('bash', [`${scripts}/claude-session-start.sh`], {
      cwd, env: { ...env, CLAUDE_CODE_REMOTE: 'true' }, input: JSON.stringify({ hook_event_name: 'SessionStart', cwd }),
    });
    start();
    start();
    writeFileSync(resolve(cwd, 'pnpm-lock.yaml'), '{"changed":true}');
    start();
    expect(readFileSync(resolve(cwd, 'installs'), 'utf8')).toBe('{}{"changed":true}');
  });
});
