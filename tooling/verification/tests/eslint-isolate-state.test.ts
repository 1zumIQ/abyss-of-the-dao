import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ESLint } from 'eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { isolateStatePlugin } from '../isolate-state/eslint-plugin.mjs';
import { isolateStateTypedParser } from '../typed-rule-parser.mjs';

const RULE = 'daoyuan-isolate/settled-isolate-state';
const PRELUDE = [
  'import { registry } from "./state";',
  'declare function load(): Promise<number>;',
  'declare function loadNow(): number;',
  'void registry;',
  '',
].join('\n');

let directory: string;
let eslint: ESLint;

/** Lines of `body`, after the shared prelude, that the rule reports. */
async function reportedLines(body: string): Promise<number[]> {
  const file = join(directory, 'entry.ts');
  writeFileSync(file, PRELUDE + body);
  const [result] = await eslint.lintFiles([file]);
  const fatal = result?.messages.find((message) => message.fatal);
  if (fatal !== undefined) throw new Error(fatal.message);
  const offset = PRELUDE.split('\n').length - 1;
  return (result?.messages ?? []).filter((message) => message.ruleId === RULE).map((message) => message.line - offset);
}

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'daoyuan-isolate-state-'));
  writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, lib: ['ES2022'] },
    files: ['state.ts', 'entry.ts'],
  }));
  writeFileSync(join(directory, 'state.ts'), 'export const registry: Array<Promise<number> | number> = [];\n');
  eslint = new ESLint({
    cwd: directory,
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.ts'],
      languageOptions: {
        parser: isolateStateTypedParser,
        parserOptions: {
          tsconfigRootDir: directory,
          project: './tsconfig.json',
          // Each case rewrites entry.ts. Under CI=true the parser would otherwise infer a
          // single run and keep the first case's program, whose types match no later text.
          disallowAutomaticSingleRunInference: true,
        },
      },
      plugins: { 'daoyuan-isolate': isolateStatePlugin },
      rules: { [RULE]: 'error' },
    }],
  });
});

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

// A cold type-aware ESLint program takes several seconds.
const lintTimeout = 60_000;

describe('settled isolate state', () => {
  it.each([
    ['a memoized pending load', 'let pending: Promise<number> | undefined;\nexport const read = () => pending ??= load();'],
    ['a singleflight map', 'const flights = new Map<string, Promise<number>>();\nexport function read(key: string) { const flight = load(); flights.set(key, flight); return flight; }'],
    ['a pending member of a module object', 'const state: { loading?: Promise<number> } = {};\nexport function start() { state.loading = load(); }'],
    ['an object literal holding a pending load', 'let cache: unknown;\nexport function start() { cache = { at: loadNow(), value: load() }; }'],
    ['a collection of pending loads', 'let batch: unknown;\nexport function start() { batch = [load()]; }'],
    ['an imported module binding', 'export function start() { registry.push(load()); }'],
    ['the global object', 'export function start() { Object.assign(globalThis, {}); (globalThis as { pending?: unknown }).pending = load(); }'],
  ])('rejects %s', async (_case, body) => {
    expect(await reportedLines(body)).toHaveLength(1);
  }, lintTimeout);

  it.each([
    ['a settled value', 'let value: number | undefined;\nexport async function read() { return value ??= await load(); }'],
    ['work shared within one call', 'export function read() { const flights = new Map<string, Promise<number>>(); flights.set("a", load()); return flights; }'],
    ['a parameter shadowing a module binding', 'const flights = new Map<string, number>();\nvoid flights;\nexport function read(flights: Map<string, Promise<number>>) { flights.set("a", load()); }'],
    ['module initialization outside any request', 'const flights = new Map<string, Promise<number>>();\nflights.set("a", load());'],
    ['a settled value pushed to an imported collection', 'export async function start() { registry.push(await load()); }'],
  ])('accepts %s', async (_case, body) => {
    expect(await reportedLines(body)).toEqual([]);
  }, lintTimeout);
});
