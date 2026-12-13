import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type * as Effect from 'effect/Effect';

import { PROVISION_NAMES } from '@daoyuan/app-manifest/provisions';
import { CLI_WORKSPACE, declaredNames, declarationPaths, loadDeclarations } from '../kernel/declarations';
import { implementationModule } from '../kernel/operation';
import { FORBIDDEN_INPUT_KEYS } from '../kernel/registry';
import { probeOperations } from '../kernel/supervisor';
import { commands } from '.';
import { runPromise } from '@daoyuan/effect-kit/run';

const repositoryRoot = fileURLToPath(new URL('../../../..', import.meta.url)).replace(/\/$/u, '');
const operations = commands.map(({ path, contract }) => ({ name: path.join(' '), path, contract }));
const declarations = await runPromise(loadDeclarations(repositoryRoot));

function enumValues(field: unknown): readonly string[] {
  const unwrapped = (field as { unwrap?: () => unknown }).unwrap?.() ?? field;
  return (unwrapped as z.ZodEnum).options.map(String);
}

describe('registered operations', () => {
  it.each(operations)('$name is named for its command path', ({ path, contract }) => {
    expect(contract.id).toBe(path.join('.'));
  });

  it.each(operations)('$name declares no App or scope selector', ({ contract }) => {
    for (const key of FORBIDDEN_INPUT_KEYS) expect(contract.input.shape).not.toHaveProperty(key);
  });

  it.each(operations.filter(({ contract }) => contract.runsIn.kind === 'each'))(
    '$name narrows by exactly the declared target names',
    ({ contract }) => {
      const placement = contract.runsIn as Extract<typeof contract.runsIn, { kind: 'each' }>;
      expect([...enumValues(contract.input.shape[placement.facet])].sort())
        .toEqual([...declaredNames(declarations, placement)].sort());
    },
  );

  it.each(operations.filter(({ contract }) => contract.runsIn.kind === 'provision'))(
    '$name has exactly one declaration providing it',
    ({ contract }) => {
      const { provision } = contract.runsIn as Extract<typeof contract.runsIn, { kind: 'provision' }>;
      expect(declarations.filter(({ declaration }) => declaration.provides?.[provision])).toHaveLength(1);
    },
  );

  // Implementations are loaded by module path in the worker, out of reach
  // of typechecking and lint: load each and compare it with its contract.
  let probes: Effect.Success<ReturnType<typeof probeOperations>>;
  beforeAll(async () => {
    probes = await runPromise(probeOperations(operations.map(({ contract }) => contract), { repositoryRoot, environment: process.env }));
  }, 120_000);

  it.each(operations)('$name loads and matches its contract', ({ contract }) => {
    expect(existsSync(join(repositoryRoot, implementationModule(contract.id)))).toBe(true);
    expect(probes.get(contract.id)).toEqual({ status: 'passed' });
  });
});

describe('one implementation per capability', () => {
  /** Source files outside build output and dependencies. */
  function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name.startsWith('.') || ['node_modules', 'dist', 'generated', 'coverage'].includes(entry.name)) return [];
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
    });
  }

  // No other workspace imports the CLI (Verification's tooling layout suite),
  // so its own sources are the only place an operation can be defined.
  it('implements every operation only at its command path', () => {
    const implementations = new Set(operations.map(({ contract }) => implementationModule(contract.id)));
    const elsewhere = sources(join(repositoryRoot, CLI_WORKSPACE))
      .map((path) => relative(repositoryRoot, path))
      .filter((path) => !implementations.has(path) && /\bdefineOperation\(/u.test(readFileSync(join(repositoryRoot, path), 'utf8')))
      .filter((path) => !path.startsWith(`${CLI_WORKSPACE}/src/kernel/`));
    expect(elsewhere).toEqual([]);
  });

  it('declares every Worker, ruleset and provision once', () => {
    for (const facet of ['worker', 'ruleset'] as const) {
      const names = declaredNames(declarations, { facet });
      expect(new Set(names).size).toBe(names.length);
    }
    for (const provision of PROVISION_NAMES) {
      expect(declarations.filter(({ declaration }) => declaration.provides?.[provision]).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('declarations', () => {
  it('exist for every App and for the data packages\' bindings, and pass their schema', async () => {
    const apps = readdirSync(join(repositoryRoot, 'apps'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(repositoryRoot, 'apps', entry.name, 'package.json')))
      .map((entry) => `apps/${entry.name}`)
      .sort();
    const declared = declarationPaths(repositoryRoot);
    expect(declared.filter((workspace) => workspace.startsWith('apps/'))).toEqual(apps);
    // The data packages depend on neither the manifest nor the CLI; their bindings declare for them.
    expect(declared.filter((workspace) => !workspace.startsWith('apps/'))).toEqual(['tooling/data-operations']);
    // loadDeclarations validated each one against the schema above.
    expect(declarations.map(({ workspace }) => workspace)).toEqual(declared);
  });
});
