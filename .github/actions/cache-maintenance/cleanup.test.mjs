import assert from 'node:assert/strict';
import test from 'node:test';
import { actionsPR, mergedPRs } from './cleanup.mjs';
import { cleanTurbo, cleanWorker } from './r2.mjs';

test('only merged PRs past the grace period qualify across GitHub and Turbo', async () => {
  const query = async () => ({ data: { repository: {
    p7: { mergedAt: '2026-01-01T00:00:00Z' }, p70: { mergedAt: null },
    p8: { mergedAt: '2026-01-01T01:50:00Z' },
  } } });
  const eligible = ids => mergedPRs(ids, query, Date.parse('2026-01-01T02:00:00Z'));
  const refs = ['refs/pull/7/merge', 'refs/pull/70/merge', 'refs/pull/8/merge', 'refs/heads/dev-cf', 'refs/pull/7/head'];
  const merged = await eligible(refs.map(actionsPR));
  assert.deepEqual(refs.filter(r => merged.has(actionsPR(r))), ['refs/pull/7/merge']);
  const batches = [];
  const keys = new Set(Array.from({ length: 1001 }, (_, i) => 'daoyuan-ci-pr-7/' + i.toString(16).padStart(16, '0')));
  const kept = ['daoyuan-ci/', 'daoyuan-ci-pr-70/', 'daoyuan-ci-pr-8/', 'daoyuan-ci-pr-7/extra/']
    .map(prefix => prefix + 'a'.repeat(16));
  for (const key of kept) keys.add(key);
  const store = {
    list: () => Array.from(keys, Key => ({ Key, Size: 1 })),
    remove: (_, objects) => {
      batches.push(objects.length);
      for (const { Key } of objects) keys.delete(Key);
    },
  };
  await cleanTurbo(store, eligible, false, () => {});
  assert.equal(batches.length, 0);
  await cleanTurbo(store, eligible, true, () => {});
  assert.deepEqual(batches, [1000, 1]);
  assert.deepEqual([...keys], kept);
});

test('a rollback between batches stops deletion before the next write', async () => {
  const old = '01234567-89ab-cdef-0123-456789abcdef';
  const live = 'abcdef01-2345-6789-abcd-ef0123456789';
  const createdOn = '2026-01-01T00:00:00Z';
  const prefix = 'runtime-cache/' + old + '/';
  let removed = 0;
  const store = {
    list: (_, path) => path === prefix ? Array.from({ length: 1001 }, (_, i) => ({ Key: prefix + i, Size: 1 }))
      : [{ Prefix: prefix }, { Prefix: 'runtime-cache/' + live + '/' }],
    remove: (_, objects) => { removed += objects.length; },
  };
  const refresh = async () => ({
    versions: [old, live].map(id => ({ id, createdOn })),
    deployments: [{ createdOn, versionIds: removed ? [old, live] : [live] }],
  });
  await assert.rejects(cleanWorker(store, 'test', refresh, true, () => {}));
  assert.equal(removed, 1000);
});
