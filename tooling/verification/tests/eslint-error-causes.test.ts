import { spawnSync } from 'node:child_process';

import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { errorCausePlugin } from '../error-causes/eslint-plugin.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: { parser: tseslint.parser },
});
const rules = errorCausePlugin.rules ?? {};

ruleTester.run('caught-error-cause', rules['caught-error-cause']!, {
  valid: [
    'try { read(); } catch (error) { throw new StorageError("read failed", { cause: error }); }',
    'try { read(); } catch (error) { throw new StorageError("read failed", { code: "READ", cause: error }); }',
    'try { read(); } catch (error) { throw new StorageError({ cause: error instanceof Error ? error : undefined }); }',
    // The constructor's own forwarding of a positional cause is error-options' concern.
    'try { read(); } catch (error) { throw new StorageError(error); }',
    // Built-in constructors belong to the core preserve-caught-error rule.
    'try { read(); } catch (error) { throw new TypeError("read failed"); }',
    'try { read(); } catch { throw new StorageError("read failed"); }',
    'try { read(); } catch (error) { schedule(() => { throw new StorageError("later"); }); }',
    'try { read(); } catch (error) { throw error; }',
    'function read() { throw new StorageError("missing"); }',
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
  ],
});

ruleTester.run('error-options', rules['error-options']!, {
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

const causeRules = ['preserve-caught-error', 'daoyuan-errors/caught-error-cause', 'daoyuan-errors/error-options'];
const droppedCauses = [
  'class FixtureError extends Error { constructor(message: string) { super(message); } }',
  'export function read(input: () => void): void {',
  '  try { input(); } catch (error) { if (error === null) throw new Error("empty"); throw new FixtureError("read failed"); }',
  '}',
  '',
].join('\n');

/** Lints in a child process, as the repository's lint tasks do, and keeps only the cause rules. */
function lintCauses(filePath: string): string[] {
  const runner = `
    import { ESLint } from 'eslint';
    const eslint = new ESLint({ cwd: process.cwd() });
    const [result] = await eslint.lintText(process.env.DAOYUAN_LINT_CODE, { filePath: process.env.DAOYUAN_LINT_PATH });
    if (result.messages.some((message) => message.fatal)) throw new Error(JSON.stringify(result.messages));
    process.stdout.write(JSON.stringify(result.messages.map((message) => message.ruleId)));
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, DAOYUAN_LINT_CODE: droppedCauses, DAOYUAN_LINT_PATH: filePath },
  });
  if (result.status !== 0) throw new Error(`ESLint fixture runner failed:\n${result.stderr}`);
  return (JSON.parse(result.stdout) as Array<string | null>)
    .filter((ruleId): ruleId is string => ruleId !== null && causeRules.includes(ruleId));
}

// A cold type-aware ESLint process took 20-31 s on the shared CI runner, so
// both lint tests get a wider budget than Vitest's 30 s default.
const lintChildTimeout = 120_000;

describe('repository lint configuration', () => {
  it('rejects dropped causes in production code', () => {
    // Type-aware ESLint requires lintText paths to belong to the active TS project.
    expect(lintCauses('apps/wiki/src/modules/catalog/applause/client/display.ts').sort()).toEqual([...causeRules].sort());
  }, lintChildTimeout);

  it('leaves tests free to throw', () => {
    expect(lintCauses('tooling/verification/tests/fixtures/error-causes.test.ts')).toEqual([]);
  }, lintChildTimeout);
});
