import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  defaultWeight,
  integrityChecks,
  missedTasks,
  planPrReuse,
  planShards,
  planStages,
  type MissedTask,
  type PlanDryRunTask,
} from '../ci-plan/plan.ts';

const stage = fc.constantFrom(...planStages);
const missedArb = fc.uniqueArray(
  fc.record({ taskId: fc.stringMatching(/^@daoyuan\/[a-z]{1,6}#[a-z:]{1,8}$/u), stage, weight: fc.integer({ min: 0, max: 400 }) }),
  { selector: ({ taskId }) => taskId, maxLength: 60 },
);
const limitsArb = fc.record({ targetWeight: fc.integer({ min: 1, max: 500 }), maxShards: fc.integer({ min: 1, max: 12 }) });
const loadOf = (shard: Readonly<Record<string, readonly string[]>>, weights: ReadonlyMap<string, number>) => (
  [...shard.static, ...shard.test].reduce((sum, taskId) => sum + weights.get(taskId)!, 0)
);

function dryRunTask(taskId: string, overrides: Partial<PlanDryRunTask> = {}): PlanDryRunTask {
  return { taskId, command: 'run', dependencies: [], dependents: [], cache: { status: 'MISS' }, ...overrides };
}

describe('Check workflow plan', () => {
  it('reuses only output-free checks certified on the same PR with the current Turbo hash', () => {
    const ref = 'refs/pull/42/merge';
    const check = dryRunTask('a#lint', {
      hash: 'abc123456789abcd',
      resolvedTaskDefinition: { cache: true, outputs: [] },
    });
    const changed = { ...check, taskId: 'b#lint' };
    const first = planPrReuse([
      check, changed,
      { ...check, taskId: 'a#build', resolvedTaskDefinition: { cache: true, outputs: ['dist/**'] } },
      { ...check, taskId: 'b#test', resolvedTaskDefinition: { cache: false, outputs: [] } },
      { ...check, taskId: 'a#test', cache: { status: 'HIT' } },
      { ...check, taskId: 'c#build', dependents: ['a#test'] },
    ], ref, undefined);
    const saved: unknown = JSON.parse(first.candidate);
    expect(saved).toEqual({ ref, passed: { 'a#lint': check.hash, 'b#lint': check.hash } });
    const ready = [
      { ...changed, hash: 'deadbeef12345678' }, { ...check, taskId: 'a#test:resolver-wasm' }, check,
    ];
    expect(planPrReuse(ready, ref, saved).reused).toEqual(new Set(['a#lint']));
    expect(planPrReuse([check], ref, saved)).toEqual({ reused: new Set(['a#lint']), candidate: '' });
    expect(planPrReuse(ready, 'refs/pull/43/merge', saved).reused.size).toBe(0);
    expect(planPrReuse(ready, 'refs/heads/dev-cf', saved)).toEqual({ reused: new Set(), candidate: '' });
    expect(planPrReuse(ready, ref, { ref, passed: [] }).reused.size).toBe(0);
  });

  it.each([
    ['packages/database/migrations/workshop/change.sql', true, false],
    ['packages/previewer/solver/src/lib.rs', false, true],
    ['packages/previewer/generated/resolver-profile/solver.wasm', false, true],
    ['packages/previewer/src/panel.tsx', false, false],
    ['pnpm-lock.yaml', true, true],
  ] as const)('selects integrity checks for %s', (file, database, wasm) => {
    expect(integrityChecks(['README.md', file])).toEqual({ database, wasm });
  });

  it('puts every missed task in exactly one shard, under its own stage', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const shards = planShards(missed, limits);
      for (const planStage of planStages) {
        expect(shards.flatMap((shard) => shard[planStage]).sort())
          .toEqual(missed.filter((task) => task.stage === planStage).map(({ taskId }) => taskId).sort());
      }
    }), { numRuns: 300, seed: 20261208 });
  });

  it('uses the fewest jobs the target weight allows, never more than the limit, and leaves none empty', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const shards = planShards(missed, limits);
      const total = missed.reduce((sum, task) => sum + task.weight, 0);
      expect(shards).toHaveLength(missed.length === 0
        ? 0
        : Math.max(1, Math.min(limits.maxShards, missed.length, Math.ceil(total / limits.targetWeight))));
      for (const shard of shards) expect(shard.static.length + shard.test.length).toBeGreaterThan(0);
    }), { numRuns: 300, seed: 20261208 });
  });

  it('keeps every job within the heaviest task of an even split', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const weights = new Map(missed.map((task) => [task.taskId, task.weight]));
      const shards = planShards(missed, limits);
      const total = missed.reduce((sum, task) => sum + task.weight, 0);
      const heaviest = Math.max(0, ...missed.map((task) => task.weight));
      for (const shard of shards) expect(loadOf(shard, weights)).toBeLessThanOrEqual(total / shards.length + heaviest);
    }), { numRuns: 300, seed: 20261208 });
  });

  it('plans the same shards whatever order Turbo lists the tasks in', () => {
    fc.assert(fc.property(
      missedArb.chain((missed) => fc.tuple(fc.constant(missed), fc.shuffledSubarray(missed, { minLength: missed.length }))),
      limitsArb,
      ([missed, shuffled], limits) => {
        expect(planShards(shuffled, limits)).toEqual(planShards(missed, limits));
      },
    ), { numRuns: 200, seed: 20261208 });
  });

  it('plans the tasks the stage asked for that miss the cache, and only those', () => {
    const graph = fc.uniqueArray(fc.record({
      name: fc.stringMatching(/^[a-z]{1,5}$/u),
      hit: fc.boolean(),
      scriptless: fc.boolean(),
      build: fc.constantFrom('none', 'hit', 'miss'),
    }), { selector: ({ name }) => name, maxLength: 20 });
    fc.assert(fc.property(graph, (packages) => {
      const tasks = packages.flatMap(({ name, hit, scriptless, build }) => {
        const root = dryRunTask(`${name}#test:unit`, {
          command: scriptless ? '<NONEXISTENT>' : 'vitest run',
          cache: { status: hit ? 'HIT' : 'MISS' },
          dependencies: build === 'none' ? [] : [`${name}#build`],
        });
        return build === 'none' ? [root] : [root, dryRunTask(`${name}#build`, {
          cache: { status: build === 'hit' ? 'HIT' : 'MISS' },
          dependents: [root.taskId],
        })];
      });
      const weights = Object.fromEntries(tasks.map(({ taskId }) => [taskId, 10]));
      const planned = missedTasks('test', tasks, weights);
      expect(planned.map(({ taskId }) => taskId).sort()).toEqual(packages
        .filter(({ hit, scriptless }) => !hit && !scriptless)
        .map(({ name }) => `${name}#test:unit`)
        .sort());
      // A missed build runs with the suite that needs it, so the suite carries its weight.
      for (const { taskId, weight } of planned) {
        const { build } = packages.find(({ name }) => taskId.startsWith(`${name}#`))!;
        expect(weight).toBe(build === 'miss' ? 20 : 10);
      }
    }), { numRuns: 200, seed: 20261208 });
  });

  it('weighs an unmeasured task as the median measured one', () => {
    expect(defaultWeight({ a: 1, b: 40, c: 7 })).toBe(7);
    expect(defaultWeight({})).toBe(1);
    expect(missedTasks('static', [dryRunTask('new#lint')], { a: 1, b: 40, c: 7 }))
      .toEqual([{ taskId: 'new#lint', stage: 'static', weight: 7 }] satisfies MissedTask[]);
  });
});
