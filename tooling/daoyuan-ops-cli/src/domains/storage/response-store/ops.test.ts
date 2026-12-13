import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import apply from './apply';
import preview from './preview';
import { runPromise } from '@daoyuan/effect-kit/run';

const active = '11111111-1111-4111-8111-111111111111';
const retired = '44444444-4444-4444-8444-444444444444';
const credentials = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'test-token-value' };
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

async function repository(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'response-store-ops-'));
  await mkdir(join(root, 'apps', 'workshop'), { recursive: true });
  await writeFile(join(root, 'apps', 'workshop', 'wrangler.jsonc'), JSON.stringify({
    env: { preview: { name: 'workshop-preview', r2_buckets: [{ binding: 'CACHE_BODIES', bucket_name: 'cache-preview' }] } },
  }));
  return root;
}

const envelope = (result: unknown, result_info?: unknown) => Response.json({ success: true, errors: [], result, result_info });

/** A Cloudflare API serving one active and one retired version; DELETE is recorded. */
function cloudflare() {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (init?.method === 'DELETE') return envelope(null);
    if (url.pathname.endsWith('/deployments')) {
      return envelope({ deployments: [{ created_on: hoursAgo(5), versions: [{ version_id: active }] }] });
    }
    if (url.pathname.endsWith('/versions')) {
      return envelope({ items: [
        { id: active, metadata: { created_on: hoursAgo(6) } },
        { id: retired, metadata: { created_on: hoursAgo(30) } },
      ] }, { total_count: 2 });
    }
    const prefix = url.searchParams.get('prefix');
    if (url.searchParams.get('delimiter')) {
      return envelope([], { delimited: [`runtime-cache/${active}/`, `runtime-cache/${retired}/`] });
    }
    return envelope([{ key: `${prefix}r2-v2/body`, size: 10 }], {});
  });
}

afterEach(() => vi.unstubAllGlobals());

/** Preview runs in the Worker's workspace; only its name reaches the capability. */
const workshop = {
  name: 'workshop',
  worker: {
    name: 'workshop',
    workers: { preview: 'workshop-preview' },
    deploy: { load: () => Promise.reject(new Error('not loaded')) },
    responseStore: true as const,
  },
};

describe('storage.response-store.preview', () => {
  it('blocks without Cloudflare credentials', async () => {
    const { context } = await createTestCapabilityContext(workshop, { repositoryRoot: await repository(), environment: {} });
    await expect(runPromise(preview.run({ worker: 'workshop', target: 'preview' }, context))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    });
  });

  it('writes the plan into the run directory and apply re-checks it without deleting', async () => {
    const fetch = cloudflare();
    vi.stubGlobal('fetch', fetch);
    const repositoryRoot = await repository();
    const previewRun = await createTestCapabilityContext(workshop, { repositoryRoot, environment: credentials });
    const result = await runPromise(preview.run({ worker: 'workshop', target: 'preview' }, previewRun.context));
    expect(result).toMatchObject({
      status: 'passed',
      data: { worker: 'workshop-preview', bucket: 'cache-preview', classes: { retired: { versions: 1 } } },
    });
    expect(result.artifactPath).toMatch(/retention-plan\.json$/u);
    expect(previewRun.steps.map(({ name }) => name))
      .toEqual(['resolve-storage', 'resolve-credentials', 'take-inventory', 'write-plan']);

    const planPath = join('plans', 'retention.json');
    await mkdir(join(repositoryRoot, 'plans'));
    await writeFile(join(repositoryRoot, planPath), await readFile(previewRun.context.artifacts.path('retention-plan.json')));
    const applyRun = await createTestCapabilityContext({}, { repositoryRoot, environment: credentials });
    const dryRun = await runPromise(apply.run({ plan: planPath, apply: false }, applyRun.context));
    expect(dryRun).toEqual({
      status: 'passed',
      data: {
        app: 'workshop',
        target: 'preview',
        worker: 'workshop-preview',
        bucket: 'cache-preview',
        applied: false,
        wouldRetire: 1,
        refused: [],
      },
    });
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
});

describe('storage.response-store.apply', () => {
  it('fails on a missing plan before reading credentials', async () => {
    const { context, steps } = await createTestCapabilityContext({}, { repositoryRoot: await repository(), environment: {} });
    await expect(runPromise(apply.run({ plan: 'absent.json', apply: false }, context))).rejects.toMatchObject({ status: 'failed' });
    expect(steps.map(({ name, status }) => [name, status])).toEqual([['read-plan', 'failed']]);
  });
});
