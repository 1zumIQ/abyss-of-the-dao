import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { commandHelp, commandSchema } from './describe';
import { defineOperationContract, eachRuleset, eachWorker, inCli, type Placement } from './operation';
import { assertValidRegistry, command } from './registry';

function contract(id: string, input: z.ZodObject, runsIn: Placement = inCli()) {
  return defineOperationContract({ id, summary: id, input, mutating: false, runsIn, timeoutMs: 1 });
}

const plan = contract('waf.plan', z.strictObject({ ruleset: z.enum(['site', 'artifact']).optional() }), eachRuleset());

describe('command registry', () => {
  it('describes one contract per command in help and schema', () => {
    expect(commandHelp(command(['waf', 'plan'], plan))).toMatchObject({
      usage: 'daoyuan waf plan [--ruleset <site|artifact>]',
      operation: 'waf.plan',
    });
    expect(commandSchema(command(['waf', 'plan'], plan))).toMatchObject({
      properties: { ruleset: { enum: ['site', 'artifact'] } },
      'x-daoyuan': { operation: 'waf.plan', mutating: false },
    });
  });

  it('rejects duplicate paths and ids that are not the command path', () => {
    expect(() => assertValidRegistry([command(['waf', 'plan'], plan), command(['waf', 'plan'], plan)]))
      .toThrow('Duplicate command waf plan');
    expect(() => assertValidRegistry([command(['waf', 'apply'], plan)])).toThrow('binds waf.plan, not waf.apply');
  });

  it('rejects App and scope selectors', () => {
    for (const key of ['app', 'scope']) {
      expect(() => assertValidRegistry([command(['x'], contract('x', z.strictObject({ [key]: z.string() })))]))
        .toThrow(`declares --${key}`);
    }
  });

  it('requires the narrowing flag of a command that runs for each target', () => {
    expect(() => assertValidRegistry([command(['waf', 'plan'], contract('waf.plan', z.strictObject({}), eachRuleset()))]))
      .toThrow('has no --ruleset flag');
  });

  it('keeps streaming commands read-only and in the CLI', () => {
    const stream = (mutating: boolean, runsIn: Placement) => command(['dev', 'start'], defineOperationContract({
      id: 'dev.start',
      summary: 'dev.start',
      input: z.strictObject({ worker: z.string().optional() }),
      mutating,
      runsIn,
      execution: 'stream',
    }));
    expect(() => assertValidRegistry([stream(false, inCli())])).not.toThrow();
    expect(() => assertValidRegistry([stream(true, inCli())]))
      .toThrow('dev.start streams; it must run in the CLI, be read-only and take no secret');
    expect(() => assertValidRegistry([stream(false, eachWorker())]))
      .toThrow('dev.start streams; it must run in the CLI, be read-only and take no secret');
  });
});
