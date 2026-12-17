import { afterEach, expect, it, vi } from 'vitest';

import { ResponseStoreRetentionWorkflow } from '@daoyuan/cache/response-store-retention';

vi.mock('cloudflare:workers', () => ({
  WorkflowEntrypoint: class {
    constructor(_ctx: unknown, protected env: unknown) {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

const old = '01234567-89ab-cdef-0123-456789abcdef';
const live = 'abcdef01-2345-6789-abcd-ef0123456789';
const prefix = 'runtime-cache/' + old + '/';
const created = '2026-01-01T00:00:00Z';

async function run(keys: number, rollback = false) {
  const deleted: number[] = [];
  const retired: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    const versions = rollback && deleted.length ? [live, old] : [live];
    const result = url.includes('/deployments')
      ? { deployments: [{ created_on: created, versions: versions.map(version_id => ({ version_id })) }] }
      : url.includes('/versions?')
        ? { items: [live, old].map(id => ({ id, metadata: { created_on: created } })) }
        : [{ id: old + ':r2-v2', hasStoredData: true }];
    return Response.json({ success: true, result, result_info: { total_count: 2 } });
  });
  const env = {
    RESPONSE_STORE_READER: JSON.stringify({ account: 'a'.repeat(32), namespace: 'b'.repeat(32), worker: 'daoyuan-wiki', token: 'test' }),
    CF_VERSION_METADATA: { id: live },
    CACHE_BODIES: {
      list: ({ delimiter, prefix: path }: { delimiter?: string; prefix: string }) => {
        if (delimiter) return { delimitedPrefixes: keys ? [prefix, 'runtime-cache/unknown/'] : [] };
        expect(path).toBe(prefix);
        return { objects: Array.from({ length: Math.min(keys, 1000) }, (_, i) => ({ key: prefix + i, size: 2 })) };
      },
      delete: (batch: string[]) => {
        keys -= batch.length;
        deleted.push(batch.length);
      },
    },
    CACHE_METADATA: {
      idFromName: (name: string) => name,
      getByName: (name: string) => ({
        retire() {
          expect(keys).toBe(0);
          retired.push(name);
          return 'retired';
        },
      }),
    },
  };
  const workflow = new ResponseStoreRetentionWorkflow({} as ExecutionContext, env as unknown as ConstructorParameters<typeof ResponseStoreRetentionWorkflow>[1]);
  const step = { do: (_name: string, fn: (context: { attempt: number }) => unknown) => fn({ attempt: 1 }) };
  await workflow.run({} as Parameters<typeof workflow.run>[0], step as unknown as Parameters<typeof workflow.run>[1]);
  return { deleted, retired };
}

it('drains full pages before metadata and finds metadata without R2 bodies', async () => {
  expect(await run(1001)).toEqual({ deleted: [1000, 1], retired: [old + ':r2-v2'] });
  expect(await run(0)).toEqual({ deleted: [], retired: [old + ':r2-v2'] });
});

it('protects a version restored to split traffic between pages', async () => {
  expect(await run(1001, true)).toEqual({ deleted: [1000], retired: [] });
});
