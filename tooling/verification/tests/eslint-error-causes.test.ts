import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ESLint, RuleTester } from 'eslint';
import { RuleTester as NativeRuleTester } from 'oxlint/plugins-dev';
import { describe, expect, it } from 'vitest';

import { errorCausePlugin } from '../error-causes/eslint-plugin.mjs';
import { caughtErrorTypedParser } from '../typed-rule-parser.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;
NativeRuleTester.describe = describe;
NativeRuleTester.it = it;
NativeRuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: { parser: caughtErrorTypedParser },
});
const rules = errorCausePlugin.rules ?? {};

ruleTester.run('caught-error-cause', rules['caught-error-cause']!, {
  valid: [
    'try { read(); } catch (error) { throw new StorageError("read failed", { cause: error }); }',
    'try { read(); } catch (error) { throw new StorageError("read failed", { code: "READ", cause: error }); }',
    'try { read(); } catch (error) { throw new StorageError({ cause: error instanceof Error ? error : undefined }); }',
    'try { read(); } catch (error) { throw new StorageError(error, { cause: error }); }',
    // The constructor's own forwarding of a positional cause is error-options' concern.
    'try { read(); } catch (error) { throw new StorageError(error); }',
    // Built-in constructors belong to the core preserve-caught-error rule.
    'try { read(); } catch (error) { throw new TypeError("read failed"); }',
    'try { read(); } catch { schedule(() => { throw new StorageError("later"); }); }',
    'try { read(); } catch { return fallback(); }',
    'try { read(); } catch (error) { schedule(() => { throw new StorageError("later"); }); }',
    'try { read(); } catch (error) { schedule(function () { throw new StorageError(error); }); }',
    'try { read(); } catch (error) { throw error; }',
    'function read() { throw new StorageError("missing"); }',
    // A tagged error takes its cause among its facts, and a factory builds it from what it is given.
    'try { read(); } catch (cause) { throw new StoreUnavailable({ stage: "read", cause }); }',
    'try { read(); } catch (error) { throw unavailable("read", error); }',
    // Answers a request; it reports nothing.
    'try { read(); } catch { throw new Response(null, { status: 404 }); }',
    'read().catch((error) => { throw new StorageError("read failed", { cause: error }); });',
    'read().catch(function (error) { throw new TypeError("read failed", { cause: error }); });',
    'read()?.catch(async (error) => { throw new StorageError(error); });',
    'read().then(use, (error) => { throw new Error("read failed", { cause: error }); });',
    // Returning a value from a handler is not a throw.
    'read().catch(() => new StorageError("read failed"));',
    'read().catch((error) => { schedule(() => { throw new StorageError("later"); }); });',
    // A fulfilment handler has no caught error.
    'read().then(() => { throw new StorageError("empty"); });',
    'read().finally(() => { throw new StorageError("closed"); });',
  ],
  invalid: [
    {
      code: 'try { read(); } catch (error) { throw new StorageError("read failed"); }',
      errors: [{ messageId: 'missingCause', data: { caught: 'error', name: 'StorageError' } }],
    },
    {
      code: 'try { read(); } catch (error) { if (retry) throw new errors.StorageError("read failed", { code: "READ" }); }',
      errors: [{ messageId: 'missingCause' }],
    },
    {
      code: 'try { read(); } catch (error) { throw new StorageError("read failed", { cause: other }); }',
      errors: [{ messageId: 'missingCause' }],
    },
    {
      code: 'try { read(); } catch (outer) { try { retry(); } catch (inner) { throw new StorageError("retry failed", { cause: outer }); } }',
      errors: [{ messageId: 'missingCause', data: { caught: 'inner', name: 'StorageError' } }],
    },
    {
      code: 'try { read(); } catch (error) { throw new StorageError({ cause: () => error }); }',
      errors: [{ messageId: 'missingCause' }],
    },
    {
      code: 'try { read(); } catch { throw new StorageError("read failed"); }',
      errors: [{ messageId: 'unboundCause', data: { name: 'StorageError' } }],
    },
    // A tagged error is a failure whatever its name ends with.
    {
      code: 'try { read(); } catch (error) { throw new StoreUnavailable({ stage: "read" }); }',
      errors: [{ messageId: 'missingCause', data: { caught: 'error', name: 'StoreUnavailable' } }],
    },
    {
      code: 'try { read(); } catch (error) { throw unavailable("read"); }',
      errors: [{ messageId: 'missingCause', data: { caught: 'error', name: 'unavailable' } }],
    },
    {
      code: 'try { read(); } catch { throw unavailable("read"); }',
      errors: [{ messageId: 'unboundCause', data: { name: 'unavailable' } }],
    },
    // Without a binding the core rule cannot see built-in errors either.
    {
      code: 'try { read(); } catch { if (retry) throw new TypeError("read failed"); }',
      errors: [{ messageId: 'unboundCause', data: { name: 'TypeError' } }],
    },
    {
      code: 'read().catch((error) => { throw new StorageError("read failed"); });',
      errors: [{ messageId: 'missingCause', data: { caught: 'error', name: 'StorageError' } }],
    },
    // No other rule covers built-in errors in a rejection handler.
    {
      code: 'read().catch(function (error) { throw new Error("read failed"); });',
      errors: [{ messageId: 'missingCause', data: { caught: 'error', name: 'Error' } }],
    },
    // A built-in error's positional argument is its message.
    {
      code: 'read().catch((error) => { throw new Error(error); });',
      errors: [{ messageId: 'missingCause' }],
    },
    {
      code: 'read().catch(() => { throw new StorageError("read failed"); });',
      errors: [{ messageId: 'unboundCause', data: { name: 'StorageError' } }],
    },
    {
      code: 'read().then(use, async (reason) => { throw new StorageError("read failed", { code: "READ" }); });',
      errors: [{ messageId: 'missingCause', data: { caught: 'reason', name: 'StorageError' } }],
    },
    {
      code: 'read().then(use, () => { throw new Error("read failed"); });',
      errors: [{ messageId: 'unboundCause', data: { name: 'Error' } }],
    },
  ],
});

const nativeRuleTester = new NativeRuleTester({
  languageOptions: { parserOptions: { lang: 'ts' } },
});

// Both engines implement the same rule API, but publish separate context types.
nativeRuleTester.run('error-options', rules['error-options'] as unknown as Parameters<NativeRuleTester['run']>[1], {
  valid: [
    'class StorageError extends Error { constructor(message: string, options?: ErrorOptions) { super(message, options); } }',
    'class StorageError extends Error { constructor(readonly code: string, options: ErrorOptions = {}) { super(code, options); } }',
    'class StorageError extends Error { constructor(message: string, options?: Readonly<ErrorOptions & { code?: string }>) { super(message, options); } }',
    'class StorageError extends Error { constructor(cause: unknown) { super("read failed", { cause }); } }',
    'class StorageError extends Error { constructor(readonly cause: unknown) { super("read failed", { cause }); } }',
    'class StorageError extends Error { constructor(details: { cause?: unknown }) { super("read failed", details.cause === undefined ? undefined : { cause: details.cause }); } }',
    'class StorageError extends Error { constructor(...parameters: ConstructorParameters<typeof Error>) { super(...parameters); } }',
    'class QuotaError extends StorageError { constructor(readonly limit: number, options?: ErrorOptions) { super("QUOTA", "Storage quota exceeded", options); } }',
    'type StorageErrorOptions = ErrorOptions & Readonly<{ code?: string }>;\nclass StorageError extends Error { constructor(message: string, options?: StorageErrorOptions) { super(message, options); } }',
    'interface StorageErrorOptions extends ErrorOptions { code?: string }\nexport class StorageError extends Error { constructor(message: string, options: StorageErrorOptions = {}) { super(message, options); } }',
    'class StorageError extends Error { constructor(message: string, options?: { cause?: unknown; code: string }) { super(message, options); } }',
    'class QuotaError extends StorageError {}',
    'class Store extends Base { constructor(name: string) { super(name); } }',
  ],
  invalid: [
    {
      code: 'class StorageError extends Error { constructor(message: string) { super(message); } }',
      errors: [{ messageId: 'dropsOptions', data: { name: 'StorageError' } }],
    },
    {
      code: 'class StorageError extends Error { constructor(message: string, options?: { code: string }) { super(message, options); } }',
      errors: [{ messageId: 'dropsOptions' }],
    },
    {
      code: 'type StorageErrorOptions = Readonly<{ code?: string }>;\nclass StorageError extends Error { constructor(message: string, options?: StorageErrorOptions) { super(message, options); } }',
      errors: [{ messageId: 'dropsOptions' }],
    },
    {
      code: 'class StorageError extends Error { constructor(message: string, cause: unknown) { super(message, { cause: currentCause }); } }',
      errors: [{ messageId: 'dropsOptions' }],
    },
    {
      code: 'const QuotaError = class extends errors.StorageError { constructor() { super("QUOTA"); } };',
      errors: [{ messageId: 'dropsOptions', data: { name: 'error' } }],
    },
  ],
});

const residualCauseRules = ['daoyuan-errors/caught-error-cause'];
const droppedCauses = [
  'class FixtureError extends Error { constructor(message: string) { super(message); } }',
  'export function read(input: () => void): void {',
  '  try { input(); } catch (error) { if (error === null) throw new Error("empty"); throw new FixtureError("read failed"); }',
  '}',
  '',
].join('\n');

/** Keeps the residual typed rule; native-lint.smoke.test.ts covers the native cause rules and their scopes. */
function lintCauses(fixtures: Array<{ filePath: string; code: string }>, diskFiles = false): string[][] {
  const runner = `
    import { ESLint } from 'eslint';
    const eslint = new ESLint({ cwd: process.cwd() });
    const output = [];
    for (const { filePath, code } of JSON.parse(process.env.DAOYUAN_LINT_FIXTURES)) {
      const [result] = await eslint.lintText(code, { filePath });
      if (result.messages.some((message) => message.fatal)) throw new Error(JSON.stringify(result.messages));
      output.push(result.messages.map((message) => message.ruleId));
    }
    process.stdout.write(JSON.stringify(output));
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DAOYUAN_LINT_FIXTURES: JSON.stringify(fixtures),
      DAOYUAN_LINT_DISK_FILES: String(diskFiles),
    },
  });
  if (result.status !== 0) throw new Error(`ESLint fixture runner failed:\n${result.stderr}`);
  return (JSON.parse(result.stdout) as Array<Array<string | null>>).map((messages) => messages
    .filter((ruleId): ruleId is string => ruleId !== null && residualCauseRules.includes(ruleId)));
}

// A cold type-aware ESLint process took 20-31 s on the shared CI runner, so
// both lint tests get a wider budget than Vitest's 30 s default.
const lintChildTimeout = 120_000;

/** typescript-eslint marks a rule that needs type information in its docs, which ESLint's types do not declare. */
function requiresTypeChecking(rule: unknown): boolean {
  return (rule as { meta?: { docs?: { requiresTypeChecking?: unknown } } } | undefined)?.meta?.docs?.requiresTypeChecking === true;
}

describe('repository lint configuration', () => {
  it('delegates built-in typed lint and TypeScript unused bindings out of ESLint', async () => {
    const eslint = new ESLint({ cwd: process.cwd() });
    for (const filePath of [
      'packages/applause/src/client/display.ts',
      'tooling/verification/tests/eslint-error-causes.test.ts',
      'apps/workshop/tooling/testing/browser-tests/notifications/notifications.spec.ts',
    ]) {
      const config = await eslint.calculateConfigForFile(filePath);
      if (config === undefined) throw new Error(`${filePath} has no ESLint configuration`);
      const activeRules = Object.entries(config.rules ?? {})
        .filter(([, setting]) => Array.isArray(setting) && setting[0] !== 0)
        .map(([ruleId]) => ruleId);
      expect(activeRules, filePath).not.toContain('no-unused-vars');
      expect(activeRules, filePath).not.toContain('@typescript-eslint/no-unused-vars');
      const typescriptRules = config.plugins['@typescript-eslint']?.rules ?? {};
      const typedRules = activeRules.filter((ruleId) => ruleId.startsWith('@typescript-eslint/')
        && requiresTypeChecking(typescriptRules[ruleId.slice('@typescript-eslint/'.length)]));
      expect(typedRules, filePath).toEqual([]);
    }
  });

  it.each([false, true])('rejects dropped causes and checks edited positional parameters (diskFiles=%s)', (diskFiles) => {
    // Type-aware ESLint requires lintText paths to belong to the active TS project.
    const filePath = 'packages/applause/src/client/display.ts';
    const results = lintCauses([
      { filePath, code: droppedCauses },
      {
        filePath,
        code: 'class FixtureError extends Error { constructor(cause: unknown) { super("failed", { cause }); } }\n'
          + 'export function read(input: () => void): void { try { input(); } catch (error) { throw new FixtureError(error); } }',
      },
      {
        filePath,
        code: 'class FixtureError extends Error { constructor(details: unknown, options?: ErrorOptions) { super("failed", options); void details; } }\n'
          + 'export function read(input: () => void): void { try { input(); } catch (error) { throw new FixtureError(error); } }',
      },
    ], diskFiles);
    expect(results.map((rules) => rules.sort())).toEqual([
      [...residualCauseRules].sort(),
      [],
      ['daoyuan-errors/caught-error-cause'],
    ]);
  }, lintChildTimeout);

  it.each([false, true])('checks imported constructor signatures with the optimized parser (explicitProject=%s)', async (explicitProject) => {
    const directory = mkdtempSync(join(tmpdir(), 'daoyuan-error-causes-'));
    try {
      writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true },
        // The explicit project must override this deliberately narrower default.
        files: explicitProject ? ['errors.ts'] : ['errors.ts', 'entry.ts'],
      }));
      writeFileSync(join(directory, 'tsconfig.lint.json'), JSON.stringify({
        extends: './tsconfig.json', files: ['errors.ts', 'entry.ts'],
      }));
      writeFileSync(join(directory, 'errors.ts'), [
        'export class CauseError extends Error { constructor(cause: unknown) { super("failed", { cause }); } }',
        'export class DetailsError extends Error { constructor(details: unknown, options?: ErrorOptions) { super("failed", options); void details; } }',
      ].join('\n'));
      writeFileSync(join(directory, 'entry.ts'), [
        'import { CauseError, DetailsError } from "./errors";',
        'try { read(); } catch (error) { throw new CauseError(error); }',
        'try { read(); } catch (error) { throw new DetailsError(error); }',
        'try { read(); } catch (outer) { try { retry(); } catch (inner) { throw new DetailsError(inner); } }',
        'try { read(); } catch (error) { throw new DetailsError(error, { cause: error instanceof Error ? error : undefined }); }',
        'try { read(); } catch (error) { schedule(() => { throw new DetailsError(error); }); }',
      ].join('\n'));
      const eslint = new ESLint({
        cwd: directory,
        overrideConfigFile: true,
        overrideConfig: [{
          files: ['**/*.ts'],
          languageOptions: {
            parser: caughtErrorTypedParser,
            parserOptions: {
              tsconfigRootDir: directory,
              projectService: !explicitProject,
              ...(explicitProject ? { project: './tsconfig.lint.json' } : {}),
            },
          },
          plugins: { 'daoyuan-errors': errorCausePlugin },
          rules: { 'daoyuan-errors/caught-error-cause': 'error' },
        }],
      });
      const [result] = await eslint.lintFiles(['entry.ts']);
      expect(result?.messages).toMatchObject([
        { ruleId: 'daoyuan-errors/caught-error-cause', messageId: 'missingCause', line: 3 },
        { ruleId: 'daoyuan-errors/caught-error-cause', messageId: 'missingCause', line: 4 },
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, lintChildTimeout);

  it('keeps unsaved imported constructor edits in the default ESLint API', () => {
    const errorPath = 'packages/applause/src/client/display.ts';
    const callerPath = 'packages/applause/src/client/ApplauseProvider.tsx';
    const caller = 'import { FixtureError } from "./display";\n'
      + 'export function read(input: () => void): void { try { input(); } catch (error) { throw new FixtureError(error); } }';
    expect(lintCauses([
      {
        filePath: errorPath,
        code: 'export class FixtureError extends Error { constructor(cause: unknown) { super("failed", { cause }); } }',
      },
      { filePath: callerPath, code: caller },
      {
        filePath: errorPath,
        code: 'export class FixtureError extends Error { constructor(details: unknown, options?: ErrorOptions) { super("failed", options); void details; } }',
      },
      { filePath: callerPath, code: caller },
    ])).toEqual([[], [], [], ['daoyuan-errors/caught-error-cause']]);
  }, lintChildTimeout);

  // An explicit type project parses the file on disk, so these entries are checked through their configuration.
  it.each([
    'apps/wiki/src/app/cloudflare-worker.ts',
    'apps/check-ip/src/app/cloudflare-worker.ts',
    'apps/notification-worker/src/cloudflare-worker.ts',
    'apps/og-worker/src/cloudflare-worker.ts',
    'packages/config/local-environment.ts',
  ])('holds %s to the cause rule and parses it', async (filePath) => {
    const eslint = new ESLint({ cwd: process.cwd() });
    const config = await eslint.calculateConfigForFile(filePath);
    const [result] = await eslint.lintFiles([filePath]);

    expect(config?.rules?.['daoyuan-errors/caught-error-cause']).toEqual([2]);
    expect(result?.messages.filter(({ fatal }) => fatal)).toEqual([]);
  }, lintChildTimeout);

  it('leaves tests free to throw', () => {
    expect(lintCauses([
      'tooling/verification/tests/eslint-error-causes.test.ts',
      'apps/workshop/tooling/testing/browser-tests/notifications/notifications.spec.ts',
    ].map((filePath) => ({
      filePath,
      code: droppedCauses,
    })))).toEqual([[], []]);
  }, lintChildTimeout);
});
