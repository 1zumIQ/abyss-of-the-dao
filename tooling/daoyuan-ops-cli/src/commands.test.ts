import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { commands } from './commands';
import { probeBinding } from './supervisor';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, '');
const bindings = commands.flatMap((definition) => definition.operations.map((binding) => ({
  name: `${definition.path.join(' ')} (${binding.contract.id})`,
  binding,
})));

// Implementations are loaded by module specifier in the worker, out of reach
// of typechecking and lint: load each under its declared runtime instead.
describe('registered operations', () => {
  it.each(bindings)('$name loads and matches its contract', async ({ binding }) => {
    expect(await probeBinding(binding, { repositoryRoot, environment: process.env })).toEqual({ status: 'passed' });
  }, 120_000);
});
