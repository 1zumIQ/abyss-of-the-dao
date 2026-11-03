import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { probeOperation } from '../kernel/supervisor';
import { commands } from '.';

const repositoryRoot = fileURLToPath(new URL('../../../..', import.meta.url)).replace(/\/$/u, '');
const operations = commands.flatMap((definition) => definition.operations.map((contract) => ({
  name: `${definition.path.join(' ')} (${contract.id})`,
  path: definition.path,
  contract,
})));

describe('registered operations', () => {
  it.each(operations)('$name lives at its command path', ({ path, contract }) => {
    expect(contract.runtime.module).toMatch(new RegExp(`/${path.join('/')}\\.ts$`, 'u'));
  });

  // Implementations are loaded by module path in the worker, out of reach
  // of typechecking and lint: load each under its declared runtime instead.
  it.each(operations)('$name loads and matches its contract', async ({ contract }) => {
    expect(await probeOperation(contract, { repositoryRoot, environment: process.env })).toEqual({ status: 'passed' });
  }, 120_000);
});
