import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  defineRule,
  defineRuleset,
  RuleExecutionError,
  runRuleset,
  runRulesetSync,
  scopeRule,
  type Rule,
  type RuleExecutionOptions,
  type RuleResult,
} from '@daoyuan/rule-engine/engine';

const negativeRule = defineRule<number, number>({
  ruleId: 'number.negative',
  ruleVersion: '1.0.0',
  target: 'number',
  evaluate: (value) => value < 0 ? [value] : [],
});

function numberRuleset(
  severity: 'error' | 'warning' | 'info' = 'error',
  definition: Rule<number, number> = negativeRule,
) {
  return defineRuleset({
    rulesetVersion: '2026-09-05',
    rules: [{ definition, severity }],
  });
}

describe('rule registration', () => {
  it.each([
    { ruleId: '' },
    { ruleId: 'Bad.Rule' },
    { ruleId: 'rule..empty' },
    { ruleId: 'r'.repeat(129) },
    { ruleVersion: '' },
    { ruleVersion: 'Bad Version' },
    { ruleVersion: 'v'.repeat(65) },
    { target: '' },
    { target: '   ' },
    { evaluate: null },
  ])('rejects invalid rule metadata or evaluation: %j', (invalid) => {
    expect(() => defineRule({ ...negativeRule, ...invalid } as never)).toThrow();
  });

  it('accepts descriptive targets and freezes a detached definition', () => {
    const source = { ...negativeRule, target: 'editable worldbook entry' };
    const rule = defineRule(source);
    source.target = 'changed';
    expect(rule.target).toBe('editable worldbook entry');
    expect(Object.isFrozen(rule)).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
  });

  it('rejects empty sets, invalid versions, and invalid severities', () => {
    expect(() => defineRuleset({ rulesetVersion: 'v1', rules: [] })).toThrow();
    expect(() => defineRuleset({
      rulesetVersion: 'Bad Version',
      rules: [{ definition: negativeRule, severity: 'error' }],
    })).toThrow();
    expect(() => defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: negativeRule, severity: 'fatal' as never }],
    })).toThrow();
  });

  it('rejects the same source rule registered through two scopes', () => {
    const first = scopeRule(negativeRule, {
      select: (values: number[]) => values.map((input, scope) => ({ input, scope })),
      mapFinding: (finding, scope) => ({ finding, scope }),
    });
    const second = scopeRule(negativeRule, {
      select: (values: number[]) => values.slice(1).map((input, scope) => ({ input, scope })),
      mapFinding: (finding, scope) => ({ finding, scope }),
    });
    expect(() => defineRuleset({
      rulesetVersion: 'v1',
      rules: [
        { definition: first, severity: 'warning' },
        { definition: second, severity: 'error' },
      ],
    })).toThrow(/number\.negative/);
  });

  it('shares one rule identity across sets with independent severity and gate', () => {
    const advisory = numberRuleset('warning');
    const blocking = numberRuleset('error');
    expect(advisory.rules[0].definition).toBe(negativeRule);
    expect(blocking.rules[0].definition).toBe(negativeRule);
    expect(runRulesetSync(advisory, -2).summary).toEqual({
      errorCount: 0, warningCount: 1, infoCount: 0, gate: 'passed',
    });
    expect(runRulesetSync(blocking, -2).summary).toEqual({
      errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked',
    });
    expect(Object.isFrozen(advisory)).toBe(true);
    expect(Object.isFrozen(advisory.rules)).toBe(true);
    expect(Object.isFrozen(advisory.rules[0])).toBe(true);
  });
});

describe('scope bindings', () => {
  const located = scopeRule(negativeRule, {
    select: (values: readonly number[]) => values.map((input, index) => ({ input, scope: index })),
    mapFinding: (value, index) => ({ value, path: `/${index}` }),
  });

  it('evaluates selected inputs in order and maps each finding to its own scope', () => {
    const expected = [
      { value: -3, path: '/0' },
      { value: -1, path: '/2' },
    ];
    expect(located.evaluate([-3, 2, -1])).toEqual(expected);
    expect(located.evaluateSync([-3, 2, -1])).toEqual(expected);
    expect(located.rule).toBe(negativeRule);
  });

  it('preserves the source identity when scopes are nested', () => {
    const nested = scopeRule(located, {
      select: (groups: readonly (readonly number[])[]) => groups.map((input, scope) => ({ input, scope })),
      mapFinding: (finding, group) => ({ ...finding, path: `/${group}${finding.path}` }),
    });
    const ruleset = defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: nested, severity: 'error' }],
    });
    expect(nested.rule).toBe(negativeRule);
    expect(ruleset.rules[0].definition).toBe(negativeRule);
    expect(runRulesetSync(ruleset, [[1, -2], [-3]]).results[0].findings).toEqual([
      { value: -2, path: '/0/1' },
      { value: -3, path: '/1/0' },
    ]);
  });

  it.each([{ values: [] }, { values: [-3, 2, -1] }])('wraps and completes the whole binding once for $values', async ({ values }) => {
    const events: string[] = [];
    const ruleset = defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: located, severity: 'error' }],
    });
    const report = await runRuleset(ruleset, values, {
      evaluate: async (operation, rule) => {
        events.push(`start:${rule.ruleId}`);
        const findings = await operation();
        events.push(`end:${findings.length}`);
        return findings;
      },
      onRuleComplete: (result, ordinal) => {
        events.push(`complete:${ordinal}:${result.findings.length}`);
      },
    });
    const count = values.length === 0 ? 0 : 2;
    expect(events).toEqual(['start:number.negative', `end:${count}`, `complete:0:${count}`]);
    expect(report.results).toHaveLength(1);
    expect(report.summary.errorCount).toBe(count);
  });

  it('waits for one selected input before starting the next', async () => {
    const events: string[] = [];
    const asyncRule = defineRule<number, number>({
      ...negativeRule,
      evaluate: async (value) => {
        events.push(`start:${value}`);
        await Promise.resolve();
        events.push(`end:${value}`);
        return [value];
      },
    });
    const binding = scopeRule(asyncRule, {
      select: (values: number[]) => values.map((input, scope) => ({ input, scope })),
      mapFinding: (value, index) => ({ value, index }),
    });
    const result = await binding.evaluate([2, 1]);
    expect(events).toEqual(['start:2', 'end:2', 'start:1', 'end:1']);
    expect(result).toEqual([{ value: 2, index: 0 }, { value: 1, index: 1 }]);
  });

  it('does not schedule remaining scopes after sync execution rejects a Promise', async () => {
    const visited: number[] = [];
    const asyncRule = defineRule<number, number>({
      ...negativeRule,
      evaluate: async (value) => {
        visited.push(value);
        await Promise.resolve();
        return [value];
      },
    });
    const binding = scopeRule(asyncRule, {
      select: (values: number[]) => values.map((input, scope) => ({ input, scope })),
      mapFinding: (value) => value,
    });
    const nested = scopeRule(binding, {
      select: (groups: number[][]) => groups.map((input, scope) => ({ input, scope })),
      mapFinding: (value) => value,
    });
    expect(() => runRulesetSync(defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: nested, severity: 'error' }],
    }), [[1, 2], [3]])).toThrow(RuleExecutionError);
    await Promise.resolve();
    await Promise.resolve();
    expect(visited).toEqual([1]);
  });
});

describe('ruleset execution', () => {
  function collectionRuleset(events: string[] = []) {
    return defineRuleset({
      rulesetVersion: 'v1',
      rules: (['warning', 'info', 'error', 'warning'] as const).map((severity, index) => ({
        definition: defineRule<unknown, number>({
          ruleId: `rule.${index}`,
          ruleVersion: 'v1',
          target: 'input',
          evaluate: () => {
            events.push(`evaluate:${index}`);
            return [index];
          },
        }),
        severity,
      })),
    });
  }

  it('returns every rule in order with owned metadata and finding totals by default', () => {
    const result = runRulesetSync(collectionRuleset(), undefined);
    expect(result).toEqual({
      rulesetVersion: 'v1',
      results: [
        { ruleId: 'rule.0', ruleVersion: 'v1', target: 'input', severity: 'warning', findings: [0] },
        { ruleId: 'rule.1', ruleVersion: 'v1', target: 'input', severity: 'info', findings: [1] },
        { ruleId: 'rule.2', ruleVersion: 'v1', target: 'input', severity: 'error', findings: [2] },
        { ruleId: 'rule.3', ruleVersion: 'v1', target: 'input', severity: 'warning', findings: [3] },
      ],
      summary: { errorCount: 1, warningCount: 2, infoCount: 1, gate: 'blocked' },
    });
  });

  it('continues through warnings and info, stopping only after a finding with error severity', () => {
    const events: string[] = [];
    const report = runRulesetSync(collectionRuleset(events), undefined, {
      stopOnError: true,
      onRuleComplete: (_result, ordinal) => { events.push(`complete:${ordinal}`); },
    });
    expect(events).toEqual([
      'evaluate:0', 'complete:0', 'evaluate:1', 'complete:1', 'evaluate:2', 'complete:2',
    ]);
    expect(report.results).toHaveLength(3);
    expect(report.summary).toEqual({ errorCount: 1, warningCount: 1, infoCount: 1, gate: 'blocked' });
  });

  it('does not stop on an error rule with no findings', () => {
    const ruleset = defineRuleset({
      rulesetVersion: 'v1',
      rules: [
        { definition: negativeRule, severity: 'error' },
        { definition: defineRule({ ...negativeRule, ruleId: 'number.second' }), severity: 'info' },
      ],
    });
    expect(runRulesetSync(ruleset, 1, { stopOnError: true }).results).toHaveLength(2);
  });

  it('awaits each evaluation and completion before starting the next rule', async () => {
    const events: string[] = [];
    const ruleset = collectionRuleset(events);
    const report = await runRuleset(ruleset, undefined, {
      stopOnError: true,
      evaluate: async (operation, rule) => {
        events.push(`wrap:${rule.ruleId}`);
        await Promise.resolve();
        return operation();
      },
      onRuleComplete: async (_result, ordinal) => {
        await Promise.resolve();
        events.push(`complete:${ordinal}`);
      },
    });
    expect(events).toEqual([
      'wrap:rule.0', 'evaluate:0', 'complete:0',
      'wrap:rule.1', 'evaluate:1', 'complete:1',
      'wrap:rule.2', 'evaluate:2', 'complete:2',
    ]);
    expect(report).toEqual(runRulesetSync(collectionRuleset(), undefined, { stopOnError: true }));
  });

  it('allows domain normalization and counts the normalized findings', () => {
    const rule = defineRule<number[], number>({ ...negativeRule, evaluate: (input) => input });
    const result = runRulesetSync(defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: rule, severity: 'info' }],
    }), [3, 1, 1], {
      normalizeFindings: (findings, identity) => {
        expect(identity).toBe(rule);
        return [...new Set(z.array(z.number()).parse(findings))].sort((left, right) => left - right);
      },
    });
    expect(result.results[0].findings).toEqual([1, 3]);
    expect(result.summary).toEqual({ errorCount: 0, warningCount: 0, infoCount: 2, gate: 'passed' });
  });

  it('copies and freezes output containers without freezing editor input', () => {
    const input = { values: [-1] };
    const rule = defineRule<typeof input, number>({ ...negativeRule, evaluate: (state) => state.values });
    const result = runRulesetSync(defineRuleset({
      rulesetVersion: 'v1',
      rules: [{ definition: rule, severity: 'error' }],
    }), input);
    input.values.push(-2);
    expect(result.results[0].findings).toEqual([-1]);
    expect(Object.isFrozen(input)).toBe(false);
    expect(Object.isFrozen(input.values)).toBe(false);
    for (const container of [result, result.results, result.results[0], result.results[0].findings, result.summary]) {
      expect(Object.isFrozen(container)).toBe(true);
    }
  });
});

describe('fail-closed execution', () => {
  it.each([undefined, null, {}, 'finding'])('rejects non-array rule output: %j', async (output) => {
    const ruleset = numberRuleset('error', defineRule({ ...negativeRule, evaluate: () => output as never }));
    expect(() => runRulesetSync(ruleset, 1)).toThrow(RuleExecutionError);
    await expect(runRuleset(ruleset, 1)).rejects.toMatchObject({ ruleId: negativeRule.ruleId, phase: 'evaluate' });
  });

  it('preserves the failed rule and original evaluation cause without running later rules', async () => {
    const cause = new Error('invalid source');
    const completed: RuleResult<number>[] = [];
    const ruleset = defineRuleset({
      rulesetVersion: 'v1',
      rules: [
        { definition: negativeRule, severity: 'warning' },
        { definition: defineRule<number, number>({ ...negativeRule, ruleId: 'rule.failed', evaluate: () => { throw cause; } }), severity: 'error' },
        { definition: defineRule({ ...negativeRule, ruleId: 'rule.later' }), severity: 'error' },
      ],
    });
    await expect(runRuleset(ruleset, -1, {
      onRuleComplete: (result) => { completed.push(result); },
    })).rejects.toMatchObject({ name: 'RuleExecutionError', ruleId: 'rule.failed', phase: 'evaluate', cause });
    expect(completed.map((result) => result.ruleId)).toEqual([negativeRule.ruleId]);
  });

  it('classifies completion failure separately from evaluation', async () => {
    const cause = new Error('lease expired');
    await expect(runRuleset(numberRuleset(), 1, {
      onRuleComplete: async () => { throw cause; },
    })).rejects.toMatchObject({ ruleId: negativeRule.ruleId, phase: 'complete', cause });
  });

  it('classifies wrapper and normalization failures as evaluation failures', async () => {
    const cause = new Error('deadline or invalid findings');
    const fail = () => { throw cause; };
    for (const options of [{ evaluate: fail }, { normalizeFindings: fail }]) {
      await expect(runRuleset(numberRuleset(), 1, options)).rejects.toMatchObject({
        ruleId: negativeRule.ruleId, phase: 'evaluate', cause,
      });
    }
    expect(() => runRulesetSync(numberRuleset(), 1, {
      normalizeFindings: () => null as never,
    })).toThrow(RuleExecutionError);
  });

  it('rejects async evaluation in sync mode and observes its rejected Promise', async () => {
    const ruleset = numberRuleset('error', defineRule({
      ...negativeRule,
      evaluate: async () => { throw new Error('async evaluation'); },
    }));
    expect(() => runRulesetSync(ruleset, 1)).toThrow(expect.objectContaining({
      ruleId: negativeRule.ruleId, phase: 'evaluate', cause: expect.any(TypeError),
    }));
    await Promise.resolve();
  });

  it.each(['evaluate', 'complete'] as const)('rejects async %s hooks in sync mode', async (phase) => {
    const rejected = () => Promise.reject(new Error('async hook'));
    const options: RuleExecutionOptions<number> = phase === 'evaluate'
      ? { evaluate: rejected }
      : { onRuleComplete: rejected };
    expect(() => runRulesetSync(numberRuleset(), 1, options)).toThrow(expect.objectContaining({
      ruleId: negativeRule.ruleId, phase, cause: expect.any(TypeError),
    }));
    await Promise.resolve();
  });
});
