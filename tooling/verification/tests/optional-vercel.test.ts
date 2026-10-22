import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const runner = fileURLToPath(new URL('../run-optional-vercel.ts', import.meta.url));
const directories: string[] = [];

function runGate(fileValue?: string, override?: string, exitCode = 0) {
  const directory = mkdtempSync(join(tmpdir(), 'daoyuan-vercel-gate-'));
  directories.push(directory);
  const bin = join(directory, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), `#!/usr/bin/env node
require('node:fs').writeFileSync('invocation.json', JSON.stringify({
  args: process.argv.slice(2),
  unrelated: process.env.UNRELATED_ROOT_VALUE,
}));
process.exit(${exitCode});
`, { mode: 0o755 });
  if (fileValue !== undefined) {
    writeFileSync(join(directory, '.env.local'),
      `DAOYUAN_VERIFY_VERCEL="${fileValue}" # local preference\nUNRELATED_ROOT_VALUE=private\n`);
  }
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  delete env.DAOYUAN_VERIFY_VERCEL;
  delete env.UNRELATED_ROOT_VALUE;
  if (override !== undefined) env.DAOYUAN_VERIFY_VERCEL = override;
  const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), runner], {
    cwd: directory,
    env,
    encoding: 'utf8',
  });
  return { ...result, directory };
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

// Each case starts the gate through tsx in a child process.
describe('optional Vercel verification command', () => {
  it.each([undefined, 'false', 'TRUE'])('skips unless explicitly true (%s)', (value) => {
    const result = runGate(value);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(result.directory, 'invocation.json'))).toBe(false);
  });

  it('reads the root env file without exporting unrelated values', () => {
    const result = runGate('true');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(result.directory, 'invocation.json'), 'utf8')))
      .toEqual({ args: ['verify:vercel'] });
  });

  it('allows shell enablement to override the file and propagates verification failure', () => {
    const result = runGate('false', 'true', 23);
    expect(result.status, result.stderr).toBe(23);
    expect(JSON.parse(readFileSync(join(result.directory, 'invocation.json'), 'utf8')))
      .toEqual({ args: ['verify:vercel'] });
  });

  it('allows the shell to disable verification over the local preference', () => {
    const result = runGate('true', 'false');
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(result.directory, 'invocation.json'))).toBe(false);
  });
}, 30_000);
