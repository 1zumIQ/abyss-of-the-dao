import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { runPromise } from '@daoyuan/effect-kit/run';
import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import characterPool from './character-pool';

const draftId = '01890d57-02d8-7cc1-98a1-000000000001';
const coreVersion = '5.6.0';
const release = buildWorkshopCharacterPoolDlcRelease(coreVersion);
const dlcPackageId = release.packageId;
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const input = characterPool.input.parse({ target: 'preview', draft: draftId, expectedRevision: '3', coreVersion });
const entryIdOf = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${String(index + 100).padStart(12, '0')}`;

type Replacement = { entryId: string; type: string; target: { packageId: string; entryId: string }; patch?: unknown[]; textPatch?: unknown };

function server(coreVersion = '5.6.0') {
  const release = buildWorkshopCharacterPoolDlcRelease(coreVersion);
  const state = {
    revision: 3,
    packageId: dlcPackageId as string,
    version: coreVersion,
    dependencies: {} as Record<string, string>,
    conflicts: {} as Record<string, string>,
    additions: [] as { entryId: string; type: string; label: string; localId: string | null }[],
    replacements: [] as Replacement[],
    offeredTargets: release.entries.map(({ target, type }, index) => ({ entryId: target.entryId, kind: type, label: `Slot ${index}` })),
    created: 0,
  };
  const writes: { method: string; path: string; body: { schemaVersion: number; data: Record<string, unknown> } }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    const path = url.pathname;
    const method = init?.method ?? 'GET';
    const answer = (data: unknown, schemaVersion = 1, status = 200) => Response.json({ schemaVersion, data }, { status });
    const draft = { draftId, revision: state.revision };
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body)) as (typeof writes)[number]['body'];
      writes.push({ method, path, body });
      if (body.data.expectedRevision !== state.revision) return Response.json({ error: 'stale' }, { status: 409 });
      state.revision += 1;
      if (path.endsWith('/relations')) {
        state.dependencies = body.data.dependencies as Record<string, string>;
        state.conflicts = body.data.conflicts as Record<string, string>;
        return answer({ ...draft, revision: state.revision, changed: true, payloadBytes: 1 });
      }
      if (path.endsWith('/entries')) {
        const entryId = entryIdOf(state.created++);
        const { type, target, patch, textPatch } = body.data.entry as Omit<Replacement, 'entryId'>;
        state.replacements.push({ entryId, type, target, patch, textPatch });
        return answer({ ...draft, revision: state.revision, changed: true, payloadBytes: 1, entryId }, 1, 201);
      }
      const replacement = state.replacements.find(({ entryId }) => path.endsWith(`/entries/${entryId}`));
      if (replacement !== undefined) {
        replacement.patch = (body.data.entry as Replacement).patch;
        return answer({ ...draft, revision: state.revision, changed: true, payloadBytes: 1 });
      }
      throw new Error(`Unexpected ${method} ${path}`);
    }
    if (path.endsWith('/editor')) return answer({
      package: { packageRecordId: draftId, packageId: state.packageId, slug: 'workshop_character_pool' },
      stage: 'draft', draft: { ...draft, frozen: false }, permissions: { canEdit: true },
      validation: null, submission: null, publication: null,
    });
    if (path.endsWith('/basic')) return answer({ ...draft, version: state.version, displayName: 'Character pool', summary: '', tags: [] });
    if (path.endsWith('/relations')) return answer({ ...draft, dependencies: state.dependencies, conflicts: state.conflicts });
    if (path.endsWith('/entry-targets')) {
      expect(Object.fromEntries(url.searchParams)).toEqual({ ownerId: 'daoyuan.core', ownerVersion: coreVersion });
      return answer({ ownerId: 'daoyuan.core', ownerVersion: coreVersion, entries: state.offeredTargets });
    }
    if (path.endsWith('/entries')) return answer({ ...draft, contentVersion: release.contentVersion, entries: [
      ...state.additions.map((addition, order) => ({ ...addition, operation: 'add', order })),
      ...state.replacements.map(({ entryId, type, target }) => ({
        entryId, type, operation: 'replace', target,
      })),
    ] }, 3);
    const replacement = state.replacements.find(({ entryId }) => path.endsWith(`/entries/${entryId}`));
    if (replacement !== undefined) return answer({
      ...draft, entryId: replacement.entryId, contentVersion: release.contentVersion,
      entry: { type: replacement.type, operation: 'replace', target: replacement.target, patch: replacement.patch, textPatch: replacement.textPatch },
    }, 4);
    throw new Error(`Unexpected ${method} ${path}`);
  }));
  return { state, writes };
}

function stored(index: number, patch: unknown[] = [...release.entries.filter(entry => entry.type === 'regex')[index]!.patch]): Replacement {
  return { entryId: `entry_01890d57-02d8-7cc1-98a1-${String(index + 900).padStart(12, '0')}`, type: 'regex', target: release.entries[index]!.target, patch };
}

afterEach(() => vi.unstubAllGlobals());

it('plans every slot without writing, then writes the relations and eight replacements at successive revisions', async () => {
  const remote = server();
  remote.state.dependencies = { 'daoyuan.regex.workshop_character_injection': '*' };
  const { context } = await createTestCapabilityContext({}, { environment });
  const plan = await runPromise(characterPool.run(input, context));
  expect(remote.writes).toEqual([]);
  expect(plan).toMatchObject({ status: 'passed', data: {
    applied: false, packageId: dlcPackageId, version: coreVersion,
    summary: { relations: 'update', create: 8, update: 0, unchanged: 0 },
    relations: { after: { dependencies: { 'daoyuan.core': coreVersion }, conflicts: {} } },
  } });
  expect((plan.data as { slots: unknown[] }).slots).toEqual(release.entries.map(({ target }, slotIndex) => ({
    slotIndex, target: target.entryId, label: `Slot ${slotIndex}`, action: 'create', entryId: null,
  })));

  const result = await runPromise(characterPool.run({ ...input, apply: true }, context));
  expect(remote.writes.map(({ method, path, body }) => [method, path.replace(`/workshop/api/drafts/${draftId}`, ''), body.data.expectedRevision]))
    .toEqual([['PUT', '/relations', 3], ...release.entries.map((_, index) => ['POST', '/entries', 4 + index])]);
  expect(remote.writes[0]!.body).toEqual({ schemaVersion: 1, data: {
    expectedRevision: 3, dependencies: { 'daoyuan.core': coreVersion }, conflicts: {},
  } });
  expect(remote.writes[1]!.body).toEqual({ schemaVersion: 3, data: {
    expectedRevision: 4, contentVersion: 4, ownerVersion: coreVersion, entry: release.entries[0],
  } });
  expect(result).toMatchObject({ status: 'passed', data: { applied: true, revision: 12, changed: true } });
  expect((result.data as { slots: { entryId: string }[] }).slots.map(({ entryId }) => entryId))
    .toEqual(release.entries.map((_, index) => entryIdOf(index)));
});

it('round-trips both controller text patches with the eight 5.7.0 Regex replacements', async () => {
  const remote = server('5.7.0');
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(characterPool.run({ ...input, coreVersion: '5.7.0', apply: true }, context));
  expect(remote.writes.slice(-2).map(write => write.body.data.entry)).toEqual(buildWorkshopCharacterPoolDlcRelease('5.7.0').entries.slice(-2));
  expect(result).toMatchObject({ status: 'passed', data: { applied: true, revision: 14 } });
});

it('updates only changed slots, leaves identical ones and creates missing ones', async () => {
  const remote = server();
  remote.state.dependencies = { 'daoyuan.core': coreVersion };
  remote.state.replacements = [stored(0), stored(1, [{ op: 'replace', path: '/findRegex', value: '/stale/g' }])];
  const { context } = await createTestCapabilityContext({}, { environment });
  const plan = await runPromise(characterPool.run(input, context));
  expect(plan.data).toMatchObject({ summary: { relations: 'unchanged', create: 6, update: 1, unchanged: 1 } });
  const [first, second] = (plan.data as { slots: { action: string; entryId: string | null }[] }).slots;
  expect([first, second]).toMatchObject([
    { action: 'unchanged', entryId: stored(0).entryId }, { action: 'update', entryId: stored(1).entryId },
  ]);

  const result = await runPromise(characterPool.run({ ...input, apply: true }, context));
  expect(remote.writes[0]).toEqual({
    method: 'PUT', path: `/workshop/api/drafts/${draftId}/entries/${stored(1).entryId}`,
    body: { schemaVersion: 3, data: {
      expectedRevision: 3, contentVersion: 4, ownerVersion: coreVersion, entry: release.entries[1],
    } },
  });
  expect(remote.writes.filter(({ method }) => method === 'POST')).toHaveLength(6);
  expect(result.data).toMatchObject({ applied: true, revision: 10 });
});

it('writes nothing for a draft that already is the release', async () => {
  const remote = server();
  remote.state.dependencies = { 'daoyuan.core': coreVersion };
  remote.state.replacements = release.entries.map((_, index) => stored(index));
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(characterPool.run({ ...input, apply: true }, context));
  expect(remote.writes).toEqual([]);
  expect(result.data).toMatchObject({ applied: true, revision: 3, changed: false, summary: { relations: 'unchanged', unchanged: 8 } });
});

it.each([
  ['another package', (state: ReturnType<typeof server>['state']) => { state.packageId = 'dlc:test.other'; }, 'is not dlc:daoyuan.workshop_character_pool'],
  ['a version other than the core version', (state: ReturnType<typeof server>['state']) => { state.version = '5.6.1'; }, 'must equal core version 5.6.0'],
  ['an addition', (state: ReturnType<typeof server>['state']) => {
    state.additions = [{ entryId: entryIdOf(50), type: 'regex', label: 'Extra', localId: 'extra' }];
  }, 'adds a regex entry'],
  ['a replacement of another entry', (state: ReturnType<typeof server>['state']) => {
    state.replacements = [{ ...stored(0), target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.other' } }];
  }, 'which is not an injection target'],
  ['two replacements of one slot', (state: ReturnType<typeof server>['state']) => {
    state.replacements = [stored(0), { ...stored(0), entryId: entryIdOf(60) }];
  }, 'both target'],
  ['a slot the core does not offer', (state: ReturnType<typeof server>['state']) => {
    state.offeredTargets = state.offeredTargets.slice(1);
  }, 'offers no regex entry'],
])('refuses a draft with %s before writing', async (_case, arrange, message) => {
  const remote = server();
  arrange(remote.state);
  const { context } = await createTestCapabilityContext({}, { environment });
  const result = await runPromise(characterPool.run({ ...input, apply: true }, context));
  expect(result).toMatchObject({ status: 'failed', data: { applied: false } });
  expect(result.reason).toContain(message);
  expect(remote.writes).toEqual([]);
});

it('refuses a stale revision before writing', async () => {
  const remote = server();
  remote.state.revision = 4;
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(characterPool.run({ ...input, apply: true }, context))).rejects.toThrow('at revision 4');
  expect(remote.writes).toEqual([]);
});

it('accepts only core versions the DLC has a release for', () => {
  expect(characterPool.input.safeParse({ ...input, coreVersion: '9.9.9' }).success).toBe(false);
});
