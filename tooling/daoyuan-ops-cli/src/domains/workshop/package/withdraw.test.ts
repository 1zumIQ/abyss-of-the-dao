import { afterEach, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import withdraw from './withdraw';

const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const at = '2026-11-04T22:00:00Z';

afterEach(() => vi.unstubAllGlobals());

/** Moderation governance over one MOD and one DLC, filtering by package type as the server does. */
function moderation() {
  const items = (['mod', 'dlc'] as const).map((packageType, index) => ({
    packageRecordId: `01890d57-02d8-7cc1-98a1-00000000000${index}`,
    packageId: `${packageType}:test.snow`, packageType, title: 'Snow', publisherDisplayName: null,
    firstPublishedAt: at, latestVersion: '1.0.0', releaseCount: 1,
    availability: 'available', availabilityRevision: 0, availabilityUpdatedAt: at,
  }));
  const withdrawn: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    if (init?.method !== 'DELETE') {
      const type = url.searchParams.get('packageType') ?? 'all';
      return Response.json({ schemaVersion: 1, data: {
        items: items.filter(({ packageType }) => type === 'all' || type === packageType), nextCursor: null,
      } });
    }
    const item = items.find(({ packageRecordId }) => url.pathname.endsWith(packageRecordId))!;
    Object.assign(item, { availability: 'withdrawn', availabilityRevision: 1 });
    withdrawn.push(item.packageId);
    const { data } = JSON.parse(String(init.body)) as { data: { mutationId: string } };
    return Response.json({ schemaVersion: 1, data: {
      sourceCommandSchemaVersion: 1, mutationId: data.mutationId, changed: true,
      state: {
        packageRecordId: item.packageRecordId, packageId: item.packageId, availability: 'withdrawn',
        availabilityRevision: 1, availabilityUpdatedAt: at, deletedAt: null, updatedAt: at,
      },
    } });
  }));
  return withdrawn;
}

it.each(['mod:test.snow', 'dlc:test.snow'])('plans, then withdraws exactly the published package %s', async (id) => {
  const withdrawn = moderation();
  const { context } = await createTestCapabilityContext({}, { environment });
  const input = { target: 'preview' as const, package: id, reason: 'Broken release' };

  await expect(runPromise(withdraw.run({ ...input, apply: false }, context))).resolves.toMatchObject({ data: { package: id, applied: false } });
  expect(withdrawn).toEqual([]);
  await expect(runPromise(withdraw.run({ ...input, apply: true }, context))).resolves.toMatchObject({
    data: { package: id, applied: true, availability: 'withdrawn' },
  });
  expect(withdrawn).toEqual([id]);
});

it('fails for a package moderation does not list', async () => {
  const withdrawn = moderation();
  const { context } = await createTestCapabilityContext({}, { environment });
  await expect(runPromise(withdraw.run({ target: 'preview', package: 'mod:test.rain', reason: 'Broken', apply: true }, context)))
    .rejects.toMatchObject({ status: 'failed' });
  expect(withdrawn).toEqual([]);
});
