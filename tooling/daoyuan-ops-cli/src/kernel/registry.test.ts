import { defineOperationContract } from '@daoyuan/cli/operation';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { commandHelp, commandSchema } from './describe';
import { assertValidRegistry, command, selectOperation, selectorCommand } from './registry';

function contract(id: string, scope: z.ZodType, module = `${id}.ts`) {
  return defineOperationContract({
    id,
    summary: id,
    input: z.strictObject({ scope, apply: z.boolean().default(false) }),
    mutating: true,
    runtime: { workspace: '.', module },
    timeoutMs: 1,
  });
}

const site = contract('wiki.waf.plan', z.enum(['site', 'applause']));
const artifact = contract('workshop.waf.plan', z.literal('artifact'));
const plan = selectorCommand(['waf', 'plan'], 'scope', 'Plan WAF rules', [site, artifact]);

describe('selector commands', () => {
  it('dispatch each selector value to the operation that declares it', () => {
    expect(selectOperation(plan, 'applause')).toBe(site);
    expect(selectOperation(plan, 'artifact')).toBe(artifact);
    expect(selectOperation(plan, 'unknown')).toBeUndefined();
    expect(selectOperation(plan, undefined)).toBeUndefined();
  });

  it('describe every variant in help and schema', () => {
    expect(commandHelp(plan)).toMatchObject({
      selector: '--scope',
      variants: [{ '--scope': ['site', 'applause'], operation: 'wiki.waf.plan' }, { '--scope': ['artifact'] }],
    });
    expect(commandSchema(plan)).toMatchObject({
      oneOf: [{ 'x-daoyuan': { operation: 'wiki.waf.plan' } }, { 'x-daoyuan': { operation: 'workshop.waf.plan' } }],
      'x-daoyuan': { selector: '--scope', mutating: true },
    });
  });

  it('reject ambiguous registries', () => {
    expect(() => assertValidRegistry([plan, command(['waf', 'plan'], site)])).toThrow('Duplicate command waf plan');
    expect(() => assertValidRegistry([selectorCommand(['x'], 'scope', '', [site, contract('y', z.literal('site'))])]))
      .toThrow('serves scope=site twice');
    expect(() => assertValidRegistry([{ path: ['x'], summary: '', operations: [site, artifact] }]))
      .toThrow('without a selector');
    expect(() => assertValidRegistry([command(['x'], site), command(['y'], contract('z', z.literal('site'), site.runtime.module))]))
      .toThrow('implements several operations');
  });
});
