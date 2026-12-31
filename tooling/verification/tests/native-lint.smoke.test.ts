import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, delimiter, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const runner = join(root, 'tooling/verification/lint.mjs');
const lintChildTimeout = 120_000;
const binaries = join(root, 'tooling/verification/node_modules/.bin');

function withFixtures(files: Record<string, string>, check: (directory: string) => void, parent = 'tooling/verification/tests'): void {
  const directory = mkdtempSync(join(root, parent, 'native-lint-'));
  try {
    for (const [name, code] of Object.entries(files)) writeFileSync(join(directory, name), code);
    check(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function lint(file: string, maxWarnings = 0) {
  const result = spawnSync(process.execPath, [runner, file, `--max-warnings=${maxWarnings}`], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

const positionalCause = 'class FixtureError extends Error { constructor(details: unknown) { super("failed", { cause: details }); } }\n'
  + 'export function read(input: () => void): void {\n'
  + 'try { input(); } catch (error) {\n'
  + 'throw new FixtureError(error);\n'
  + '}\n}\n';

function nativeLint(target: string) {
  return spawnSync(join(binaries, 'oxlint'), [
    '--config', join(root, '.oxlintrc.json'), '--no-ignore', '--format=json', target,
  ], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${binaries}${delimiter}${process.env.PATH}` },
  });
}

describe('compiler, native and residual lint ownership', () => {
  it('applies path-specific rules to the staged version without touching later edits', () => {
    withFixtures({ 'partial change.ts': 'setTimeout(() => 1, 1);\n' }, (directory) => {
      const file = join(directory, 'partial change.ts');
      const git = mkdtempSync(join(tmpdir(), 'daoyuan-hook-'));
      const env = { ...process.env, GIT_DIR: git, GIT_INDEX_FILE: join(git, 'index'), GIT_WORK_TREE: root };
      try {
        execFileSync('git', ['init', '--quiet'], { env });
        execFileSync('git', ['add', '--', file], { env });
        const edit = 'export const value = 42;\n';
        writeFileSync(file, edit);
        const check = spawnSync(process.execPath, ['tooling/verification/commit-message/check-staged.ts'], {
          encoding: 'utf8', env,
        });
        expect(check.status, check.stderr).toBe(1);
        expect(check.stdout).toContain('no-raw-timers');
        expect(readFileSync(file, 'utf8')).toBe(edit);
      } finally {
        rmSync(git, { recursive: true, force: true });
      }
    }, 'apps/wiki/src');
  }, lintChildTimeout);

  it('holds every workspace to the finished Effect migration from the shared configuration', () => {
    withFixtures({ 'read.ts': 'export async function read(): Promise<number> { return 1; }\n' }, (directory) => {
      const shared = nativeLint(directory);
      expect(shared.status, shared.stdout + shared.stderr).toBe(1);
      expect(shared.stdout + shared.stderr).toContain('no-async-outside-effect');
    }, 'packages/tavern-runtime/src');
  }, lintChildTimeout);

  it('applies a workspace’s own overrides through its lint command', () => {
    // Effect kit's oxlint-overrides.json exempts its timer port from no-raw-timers; the root file does not.
    const workspace = join(root, 'packages/effect-kit');
    const timerPort = 'packages/effect-kit/src/timer-port.ts';
    const shared = nativeLint(timerPort);
    expect(shared.status, shared.stdout + shared.stderr).toBe(1);
    expect(shared.stdout + shared.stderr).toContain('no-raw-timers');
    const result = spawnSync(process.execPath, [runner, relative(workspace, join(root, timerPort)), '--max-warnings=0'], {
      cwd: workspace,
      encoding: 'utf8',
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  }, lintChildTimeout);

  it('propagates errors from either lint engine and checks gitignored inputs', () => {
    withFixtures({
      '.gitignore': 'native.test.ts\n',
      'native.test.ts': 'export const values = new Array(1, 2);\n',
      'residual.ts': positionalCause,
    }, (directory) => {
      const native = lint(join(directory, 'native.test.ts'));
      expect(native.status, native.output).toBe(1);
      expect(native.output).toContain('no-array-constructor');
      const residual = lint(join(directory, 'residual.ts'));
      expect(residual.status, residual.output).toBe(1);
      expect(residual.output).toContain('daoyuan-errors/caught-error-cause');
    });
  }, lintChildTimeout);

  it('honors each engine’s directives and rejects stale suppressions', () => {
    const code = '// oxlint-disable-next-line no-array-constructor -- exercise native suppression\n'
      + 'export const values = new Array(1, 2);\n'
      + positionalCause.replace('throw new FixtureError(error);',
        '// eslint-disable-next-line daoyuan-errors/caught-error-cause -- exercise residual suppression\nthrow new FixtureError(error);');
    withFixtures({ 'directives.ts': code }, (directory) => {
      const file = join(directory, 'directives.ts');
      const active = lint(file);
      expect(active.status, active.output).toBe(0);
      for (const staleCode of [
        code.replace('new Array(1, 2)', '[1, 2]'),
        code.replaceAll('details', 'cause'),
      ]) {
        writeFileSync(file, staleCode);
        const stale = lint(file);
        expect(stale.status, stale.output).toBe(1);
        expect(stale.output).toMatch(/unused.*(?:disable|directive)/iu);
      }
    });
  }, lintChildTimeout);

  it('keeps JS unused checks and the native warning threshold', () => {
    withFixtures({ 'warning.mjs': 'const unused = 1;\n' }, (directory) => {
      const file = join(directory, 'warning.mjs');
      const strict = lint(file);
      expect(strict.status, strict.output).toBe(1);
      expect(strict.output).toContain('no-unused-vars');
      const allowed = lint(file, 1);
      expect(allowed.status, allowed.output).toBe(0);
    });
  }, lintChildTimeout);

  it('preserves option values while resolving parent-relative file targets', () => {
    withFixtures({ 'clean.test.ts': 'export {};\n', 'warning.mjs': 'const unused = 1;\n' }, (directory) => {
      const cwd = join(directory, 'cwd');
      mkdirSync(cwd);
      const cases: Array<[string[], number]> = [
        [['--format', 'json', '../clean.test.ts', '--max-warnings', '0'], 0],
        [['-f', 'json', '--max-warnings=0', '--', '../clean.test.ts'], 0],
        [['../warning.mjs', '--format=json', '--max-warnings', '1'], 0],
        [['../warning.mjs', '--max-warnings', '0'], 1],
        [['../warning.mjs', '--max-warnings=0', '--max-warnings', '1'], 0],
        [['../warning.mjs', '--max-warnings', '1', '--max-warnings=0'], 1],
      ];
      for (const [args, status] of cases) {
        const result = spawnSync(process.execPath, [runner, ...args], { cwd, encoding: 'utf8' });
        expect(result.status, result.stdout + result.stderr).toBe(status);
      }
    });
  }, lintChildTimeout);

  it('recognizes browser globals in app TS and TSX without flagging shadowed names', () => {
    const navigate = "location.assign('/dashboard'); window.location.href = '/dashboard';";
    const globals = `export function navigate() { ${navigate} }\n`;
    const shadowed = `export function navigate(location: Location, window: Window) { ${navigate} }\n`;
    withFixtures({
      'globals.test.ts': globals,
      'globals.test.tsx': globals,
      'globals.test.mjs': globals,
      'shadowed.test.ts': shadowed,
      'shadowed.test.tsx': shadowed,
    }, (directory) => {
      const result = nativeLint(directory);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const { diagnostics } = JSON.parse(result.stdout) as {
        diagnostics: Array<{ filename: string; code: string }>;
      };
      expect(diagnostics.map(({ filename, code }) => [basename(filename), code]).sort()).toEqual(
        ['globals.test.mjs', 'globals.test.ts', 'globals.test.tsx'].flatMap((filename) => [
          [filename, 'compat(next-no-location-assign-relative-destination)'],
          [filename, 'compat(next-no-location-assign-relative-destination)'],
        ]),
      );
    }, 'apps/wiki/src');
  }, lintChildTimeout);

  it('runs Promise and unsafe typed checks on production and spec files, but not test files', () => {
    const code = 'Promise.resolve();\n'
      + 'export const promiseCondition = Promise.resolve(true) ? 1 : 0;\n'
      + 'void Promise.reject("failed");\n'
      + 'export const assignment: string = JSON.parse("null");\n'
      + 'export function argument(text: string): void { text.includes(JSON.parse("null")); }\n'
      + 'export function member(text: string): boolean { return JSON.parse(text).value === 1; }\n'
      + 'export function call(text: string): void { JSON.parse(text)(); }\n'
      + 'export function returned(text: string): string { return JSON.parse(text); }\n';
    withFixtures({
      'production.ts': code,
      'fixture.spec.ts': code,
      'fixture.test.ts': code,
    }, (directory) => {
      const result = nativeLint(directory);
      expect(result.status, result.stdout + result.stderr).toBe(1);
      const { diagnostics } = JSON.parse(result.stdout) as {
        diagnostics: Array<{ filename: string; code: string }>;
      };
      const typedRules = [
        'no-floating-promises', 'no-misused-promises', 'prefer-promise-reject-errors',
        'no-unsafe-assignment', 'no-unsafe-argument', 'no-unsafe-member-access', 'no-unsafe-call', 'no-unsafe-return',
      ];
      expect(diagnostics.map(({ filename, code }) => [basename(filename), code]).sort()).toEqual(
        ['production.ts', 'fixture.spec.ts'].flatMap((filename) => typedRules.map((rule) => [filename, `typescript(${rule})`])).sort(),
      );
    });
  }, lintChildTimeout);

  it('wires native module boundaries and error-cause rules with test and spec exemptions', () => {
    const droppedCauses = 'class FixtureError extends Error { constructor(message: string) { super("Fixture: " + message); } }\n'
      + 'export function read(input: () => void): void {\n'
      + 'try { input(); } catch (error) { if (error === null) throw new Error("empty"); throw new FixtureError("failed"); }\n'
      + '}\n';
    withFixtures({
      'production.ts': droppedCauses,
      'fixture.spec.ts': droppedCauses,
      'fixture.test.ts': droppedCauses,
      'boundary.test.ts': 'import registry from "@daoyuan/content/character/registry/character-registry.json";\nvoid registry;\n',
    }, (directory) => {
      const result = nativeLint(directory);
      expect(result.status, result.stdout + result.stderr).toBe(1);
      const { diagnostics } = JSON.parse(result.stdout) as {
        diagnostics: Array<{ filename: string; code: string }>;
      };
      expect(diagnostics.map(({ filename, code }) => [basename(filename), code]).sort()).toEqual([
        ['boundary.test.ts', 'daoyuan-boundaries(path-imports)'],
        ['production.ts', 'daoyuan-errors(error-options)'],
        ['production.ts', 'eslint(preserve-caught-error)'],
      ]);
    });
  }, lintChildTimeout);

  it('resolves Node globals for the root Playwright configuration', () => {
    const result = nativeLint(join(root, 'playwright.config.ts'));
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const { diagnostics } = JSON.parse(result.stdout) as { diagnostics: unknown[] };
    expect(diagnostics).toEqual([]);
  }, lintChildTimeout);

  it('checks Cloudflare-only types and Promises through native project discovery', () => {
    withFixtures({ 'socket.ts': 'export const pair = new WebSocketPair();\npair[0].accept();\nPromise.resolve();\n' }, (directory) => {
      const result = nativeLint(directory);
      expect(result.status, result.stdout + result.stderr).toBe(1);
      const { diagnostics } = JSON.parse(result.stdout) as { diagnostics: Array<{ code: string }> };
      expect(diagnostics.map(({ code }) => code)).toEqual(['typescript(no-floating-promises)']);
    }, 'apps/wiki/src/platform/providers/cloudflare/notifications');
  }, lintChildTimeout);

  it('preserves byte-stream types across DOM and Worker declarations', () => {
    withFixtures({
      // Typed without `async`, which Effect-owned source does not use: the read result is the reader's.
      'stream.ts': 'export function reader(response: Response) { return response.body?.getReader(); }\n'
        + 'type Read = Awaited<ReturnType<NonNullable<ReturnType<typeof reader>>[\'read\']>>;\n'
        + 'export function size(result: Read) { return result.done ? undefined : result.value.byteLength; }\n',
    }, (directory) => {
      const result = nativeLint(directory);
      expect(result.status, result.stdout + result.stderr).toBe(0);
    }, 'apps/workshop/src');
  }, lintChildTimeout);

  it('retains Vue template checks and their warning threshold', () => {
    withFixtures({
      'entry.ts': 'export {};\n',
      'NativeLintWarning.vue': '<template><div></div></template>\n',
    }, (directory) => {
      const warning = lint(directory);
      expect(warning.status, warning.output).toBe(1);
      expect(warning.output).toContain('vue/html-self-closing');
      const allowed = lint(directory, 1);
      expect(allowed.status, allowed.output).toBe(0);
      writeFileSync(join(directory, 'NativeLintWarning.vue'), '<template><div v-if /></template>\n');
      const invalid = lint(directory);
      expect(invalid.status, invalid.output).toBe(1);
      expect(invalid.output).toContain('vue/valid-v-if');
    }, 'packages/character-creator/src');
  }, lintChildTimeout);

  it('delegates TS unused bindings and JSX correctness to the compiler', () => {
    const configDirectory = mkdtempSync(join(tmpdir(), 'daoyuan-compiler-lint-'));
    try {
      withFixtures({
        'unused.test.ts': 'const unusedLocal = 1;\nexport function read(unusedParameter: number) { return 1; }\n',
        'jsx.tsx': 'declare global { namespace JSX { interface IntrinsicElements { box: { value?: number } } } }\n'
          + 'export const missing = <MissingComponent />;\nexport const duplicate = <box value={1} value={2} />;\n',
      }, (directory) => {
        const linted = lint(join(directory, 'unused.test.ts'));
        expect(linted.status, linted.output).toBe(0);
        const config = join(configDirectory, 'tsconfig.json');
        writeFileSync(config, JSON.stringify({
          extends: join(root, 'packages/config/tsconfig/base.json'),
          compilerOptions: { types: [], jsx: 'preserve', incremental: false },
          files: [join(directory, 'unused.test.ts'), join(directory, 'jsx.tsx')],
        }));
        const checked = spawnSync(join(binaries, 'tsrs'), ['-p', config, '--noEmit'], { encoding: 'utf8' });
        expect(checked.status, checked.stdout + checked.stderr).not.toBe(0);
        expect(checked.stdout).toContain("'unusedLocal'");
        expect(checked.stdout).toContain("'unusedParameter'");
        expect(checked.stdout).toContain('TS2304');
        expect(checked.stdout).toContain('TS17001');
      });
    } finally {
      rmSync(configDirectory, { recursive: true, force: true });
    }
  }, lintChildTimeout);
});
