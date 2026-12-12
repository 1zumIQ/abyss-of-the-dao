import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');

describe('agent command hook', () => {
  // The hook is plain CommonJS that every agent host runs without an install,
  // and its cases live beside it for the same reason.
  it('passes its own cases', () => {
    const run = spawnSync(process.execPath, ['.agents/hooks/prevent.test.cjs'], { cwd: root, encoding: 'utf8' });

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});

describe('cloud session startup', () => {
  it('reuses an installed snapshot until the lockfile changes', () => {
    const cwd = mkdtempSync(resolve(tmpdir(), 'daoyuan-cloud-'));
    const env = { HOME: cwd, PATH: `${cwd}:${process.env.PATH}`, CLAUDE_CODE_REMOTE: 'true' };
    const scripts = 'tooling/agent-environment';
    try {
      execFileSync('git', ['init', '-q'], { cwd, env });
      mkdirSync(resolve(cwd, scripts), { recursive: true });
      for (const file of ['bootstrap.sh', 'common.sh', 'claude-session-start.sh']) {
        copyFileSync(resolve(root, scripts, file), resolve(cwd, scripts, file));
      }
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
        cwd, env, input: JSON.stringify({ hook_event_name: 'SessionStart', cwd }),
      });
      start();
      start();
      writeFileSync(resolve(cwd, 'pnpm-lock.yaml'), '{"changed":true}');
      start();
      expect(readFileSync(resolve(cwd, 'installs'), 'utf8')).toBe('{}{"changed":true}');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
