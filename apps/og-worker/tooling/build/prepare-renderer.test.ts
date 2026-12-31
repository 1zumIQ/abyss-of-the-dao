import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, it } from 'vitest';

import { callbackModule, patchEdgeBuild, prepareRenderer } from './prepare-renderer';

let directory: string;
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'og-renderer-'));
  prepareRenderer(directory);
});
afterAll(() => { rmSync(directory, { recursive: true, force: true }); });

it('compiles every binary the patched build imports', () => {
  const imported = [...readFileSync(join(directory, 'index.js'), 'utf8').matchAll(/from "\.\/([^"]+\.wasm)(?:\?module)?"/gu)].map(([, name]) => name!);

  expect(imported).toContain('hb.wasm');
  for (const name of imported) expect(WebAssembly.validate(readFileSync(join(directory, name))), name).toBe(true);
});

it.each([
  ['iii', [2, 3], 5],
  ['v', [], undefined],
])('passes a function of signature %s through as a callback', (signature, parameters, result) => {
  const add = (...values: number[]) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) : undefined);
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(callbackModule(signature)), { e: { f: add } });

  expect((exports.f as typeof add)(...parameters)).toBe(result);
});

it('stops at a build whose loader changed', () => {
  expect(() => patchEdgeBuild('export {};', ['v'])).toThrow('@vercel/og');
});
