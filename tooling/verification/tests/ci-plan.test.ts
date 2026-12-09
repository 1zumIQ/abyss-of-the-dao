import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  cacheEntryHash,
  cacheFilesToDrop,
  defaultWeight,
  missedTasks,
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
  return { taskId, hash: '0'.repeat(16), command: 'run', dependencies: [], dependents: [], cache: { status: 'MISS' }, ...overrides };
}

describe('Check workflow plan', () => {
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

describe('Check workflow cache entries', () => {
  const hash = fc.stringMatching(/^[0-9a-f]{16}$/u);
  const suffix = fc.constantFrom('.tar.zst', '-meta.json', '-manifest.json');
  const entry = fc.tuple(hash, suffix).map(([name, kind]) => `${name}${kind}`);
  const files = fc.uniqueArray(fc.oneof(entry, fc.constantFrom('.DS_Store', 'tmp', 'abc.tar.zst')), { maxLength: 30 });

  it('names the task hash of each file Turbo writes and of nothing else', () => {
    fc.assert(fc.property(hash, suffix, (name, kind) => {
      expect(cacheEntryHash(`${name}${kind}`)).toBe(name);
    }), { seed: 20261208 });
    for (const other of ['.DS_Store', 'abc.tar.zst', `${'a'.repeat(16)}.tar`, `${'A'.repeat(16)}.tar.zst`]) {
      expect(cacheEntryHash(other)).toBeNull();
    }
  });

  it('keeps exactly the entries of the current tasks for the base cache', () => {
    fc.assert(fc.property(files, fc.array(hash, { maxLength: 10 }), (present, extra) => {
      const hashes = new Set([...present.slice(0, Math.ceil(present.length / 2)).map(cacheEntryHash).filter((h) => h !== null), ...extra]);
      const dropped = new Set(cacheFilesToDrop(present, { kind: 'current', hashes }));
      for (const file of present) {
        const owner = cacheEntryHash(file);
        expect(dropped.has(file)).toBe(owner === null || !hashes.has(owner));
      }
    }), { numRuns: 200, seed: 20261208 });
  });

  it('keeps exactly what a shard wrote since its snapshot', () => {
    fc.assert(fc.property(files, files, (restored, written) => {
      const before = new Set(restored);
      const present = [...new Set([...restored, ...written])];
      const dropped = new Set(cacheFilesToDrop(present, { kind: 'added', before }));
      expect(present.filter((file) => !dropped.has(file)).sort()).toEqual(written.filter((file) => !before.has(file)).sort());
    }), { numRuns: 200, seed: 20261208 });
  });
});
