import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import get from './get';
import list from './list';
import targetSearch from '../target/search';
import { runPromise } from '@daoyuan/effect-kit/run';

const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const packageId = 'mod:test.content';
const release = {
  packageId, type: 'mod', version: '1.0.0', availability: 'available', displayName: 'Content', summary: 'World lore',
  contentCounts: { character: 0, worldbook: 1, regex: 0, script: 0 },
  relationCounts: { dependencies: 1, conflicts: 0 }, publishedAt: '2026-11-04T00:00:00Z',
};

afterEach(() => vi.unstubAllGlobals());

describe('Workshop package reads', () => {
  it('accepts the legacy Registry response versions still served by Production', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const path = new URL(url).pathname;
      const legacyRelease = {
        packageId, type: 'mod', version: '1.0.0', availability: 'available', displayName: 'Content', summary: 'World lore',
        contentVersion: 3, contentCounts: { character: 0, worldbook: 1, regex: 0, script: 0 },
        relationCounts: { dependencies: 1, conflicts: 0 }, hasReadme: false,
        artifact: { sha256: `sha256:${'a'.repeat(64)}`, byteLength: 1, contentType: 'application/octet-stream', downloadUrl: '/artifact' },
        publishedAt: '2026-11-04T00:00:00Z',
      };
      if (path.endsWith('/relations')) return Response.json({ schemaVersion: 1, data: {
        packageId, version: '1.0.0', availability: 'available',
        dependencies: [{ targetId: 'daoyuan.core', range: '=5.4.2' }], conflicts: [], truncated: false,
        completeArtifactUrl: '/artifact',
      } });
      if (path.endsWith('/entries')) return Response.json({ schemaVersion: 3, data: {
        packageId, version: '1.0.0', contentVersion: 3,
        entries: [{ entryId: 'entry', kind: 'worldbook', ordinal: 0, defaultEnabled: true }],
      } });
      if (path.endsWith('/releases/1.0.0')) return Response.json({ schemaVersion: 3, data: legacyRelease });
      return Response.json({ schemaVersion: 3, data: { packageId, type: 'mod', publisher: null, latestRelease: legacyRelease } });
    }));
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(get.run({ target: 'production', package: packageId, version: '1.0.0', readme: false, content: false }, context));
    expect(result.data).toMatchObject({ version: '1.0.0', relationsComplete: true, relations: { dependencies: [{ targetId: 'daoyuan.core' }] } });
  });

  it('accepts legacy component targets while Production is on the older Registry deployment', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Response.json({ schemaVersion: 1, data: {
      targets: [{ kind: 'component', targetId: 'daoyuan.core', displayName: 'Core', availableVersions: ['5.4.2'], availableVersionsTruncated: false, knownCoreDependencyPath: [] }],
      nextCursor: null,
    } })));
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(targetSearch.run({ target: 'production', query: 'daoyuan.core', all: false }, context));
    expect(result.data).toMatchObject({ count: 1, targets: [{ kind: 'component', targetId: 'daoyuan.core' }] });
  });

  it('follows every Registry page without writes and retains scope in the cursor request', async () => {
    const requests: URL[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      expect(init.method).toBe('GET');
      const parsed = new URL(url);
      requests.push(parsed);
      const second = parsed.searchParams.has('cursor');
      return Response.json({ schemaVersion: 1, data: {
        items: [{ packageId: second ? 'mod:test.second' : packageId, type: 'mod', latestRelease: release }],
        nextCursor: second ? null : 'next-page',
      } });
    }));
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(list.run({ target: 'production', type: 'mod', query: 'lore', all: true, authoring: false }, context));
    expect(result.data).toMatchObject({ count: 2, pages: 2, complete: true });
    expect(requests[1].searchParams.get('cursor')).toBe('next-page');
    expect(requests[1].searchParams.get('query')).toBe('lore');
    expect(requests[1].searchParams.get('type')).toBe('mod');
  });

  it('reports bounded relations as incomplete and preserves README truncation in the artifact', async () => {
    const identity = { packageId, version: '1.0.0' };
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const path = new URL(url).pathname;
      const value = path.endsWith('/relations') ? { ...identity, availability: 'available', dependencies: [{ targetId: 'daoyuan.core', range: '=5.4.2', interpretedTargetId: null }], conflicts: [], ineligibleComponentIds: [], truncated: true }
        : path.endsWith('/entries') ? { ...identity, entries: [{ entryId: 'entry', kind: 'worldbook', operation: 'add', ordinal: 0, defaultEnabled: true },
          { entryId: 'patch', kind: 'regex', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.slot' } }] }
          : path.endsWith('/readme') ? { ...identity, preview: 'Lore introduction', previewTruncated: true, rawUrl: '/readme/raw' } : release;
      return Response.json({ schemaVersion: path.endsWith('/relations') ? 2 : path.endsWith('/readme') ? 1 : 4, data: value });
    }));
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(get.run({ target: 'production', package: packageId, version: '1.0.0', readme: true, content: false }, context));
    expect(result.data).toMatchObject({ relationsComplete: false, contentCounts: { worldbook: 1 } });
    const artifact = JSON.parse(await readFile(join(context.repositoryRoot, result.artifactPath!), 'utf8'));
    expect(artifact.readme).toMatchObject({ preview: 'Lore introduction', previewTruncated: true });
  });

  it('reads other authors\' packages with offset pagination while retaining authoring actions', async () => {
    const records = ['01890d57-02d8-7cc1-98a1-000000000001', '01890d57-02d8-7cc1-98a1-000000000002'];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const request = new URL(url);
      expect(request.pathname).toBe('/workshop/api/authoring/dashboard/packages');
      expect(request.searchParams.get('ownership')).toBe('others');
      expect(request.searchParams.get('query')).toBe('lore');
      const offset = Number(request.searchParams.get('offset'));
      if (offset !== 0 && offset !== 1) throw new Error(`Unexpected authoring offset ${offset}`);
      return Response.json({ schemaVersion: 1, data: {
        packages: [{
          packageRecordId: records[offset], packageId: `mod:test.${offset}`, packageType: 'mod',
          displayName: 'Lore', stage: 'published', version: '1.0.0',
          actions: [{ kind: 'next_version', packageRecordId: records[offset] }],
        }],
        pagination: { totalCount: 2 },
      } });
    }));
    const { context } = await createTestCapabilityContext({}, { environment });
    const result = await runPromise(list.run({ target: 'production', type: 'mod', query: 'lore', all: true, authoring: true, ownership: 'others' }, context));
    expect(result.data).toMatchObject({
      source: 'authoring', complete: true, nextOffset: null,
      items: records.map((packageRecordId) => ({ packageRecordId, actions: [{ kind: 'next_version', packageRecordId }] })),
    });
  });

  it.each([
    { version: '2.0.0', availability: 'available', reason: 'different package or version' },
    { version: '1.0.0', availability: 'yanked', reason: 'availability changed' },
  ])('rejects inconsistent release partitions ($reason)', async ({ version, availability, reason }) => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const path = new URL(url).pathname;
      const data = path.endsWith('/relations') ? { packageId, version, availability, dependencies: [], conflicts: [], ineligibleComponentIds: [], truncated: false }
        : path.endsWith('/entries') ? { packageId, version: '1.0.0', entries: [] } : release;
      return Response.json({ schemaVersion: path.endsWith('/relations') ? 2 : 4, data });
    }));
    const { context } = await createTestCapabilityContext({}, { environment });
    await expect(runPromise(get.run({ target: 'production', package: packageId, version: '1.0.0', readme: false, content: false }, context))).rejects.toThrow(reason);
  });
});
