import { describe, expect, it, vi } from 'vitest';

import { parseStorageSyncSelection } from './bucket-cors';
import {
  createCloudflareLifecycleClient,
  syncScriptReviewLifecycle,
  type ScriptReviewLifecycleDependencies,
} from './sync-script-review-lifecycle';

const defaultMultipartRule = {
  id: 'Default Multipart Abort Rule',
  enabled: true,
  conditions: {},
  abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 604_800 } },
};
const artifactsRule = {
  id: 'script-review-artifacts-expire-90d',
  enabled: true,
  conditions: { prefix: 'script-review/artifacts/' },
  deleteObjectsTransition: { condition: { type: 'Age', maxAge: 7_776_000 } },
};

function dependencies(reads: unknown[][]) {
  return {
    readRules: vi.fn(async () => {
      const rules = reads.shift();
      if (!rules) throw new Error('Unexpected lifecycle read');
      return rules;
    }),
    writeRules: vi.fn<ScriptReviewLifecycleDependencies['writeRules']>(async () => undefined),
    log: vi.fn(),
  } satisfies ScriptReviewLifecycleDependencies;
}

describe('Script Review artifacts lifecycle synchronization', () => {
  it('leaves a current bucket untouched even with --apply', async () => {
    const deps = dependencies([[defaultMultipartRule, artifactsRule]]);

    await syncScriptReviewLifecycle('preview', true, deps);

    expect(deps.writeRules).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringMatching(/^CURRENT preview: daoyuan-workshop-preview-private /u));
  });

  it('reports drift without writing during the default dry run', async () => {
    const deps = dependencies([[defaultMultipartRule]]);

    await syncScriptReviewLifecycle('production', false, deps);

    expect(deps.writeRules).not.toHaveBeenCalled();
    expect(deps.readRules).toHaveBeenCalledOnce();
    expect(deps.log).toHaveBeenCalledWith(expect.stringMatching(/^DRIFT production: daoyuan-workshop-private would append /u));
  });

  it('writes the full rule list and accepts a key-order-independent readback', async () => {
    const reordered = {
      deleteObjectsTransition: { condition: { maxAge: 7_776_000, type: 'Age' } },
      conditions: { prefix: 'script-review/artifacts/' },
      enabled: true,
      id: 'script-review-artifacts-expire-90d',
    };
    const deps = dependencies([[defaultMultipartRule], [defaultMultipartRule, reordered]]);

    await syncScriptReviewLifecycle('preview', true, deps);

    expect(deps.writeRules).toHaveBeenCalledExactlyOnceWith([defaultMultipartRule, artifactsRule]);
    expect(deps.log).toHaveBeenCalledWith(expect.stringMatching(/^VERIFIED preview: /u));
  });

  it('accepts a readback where the API added or normalized fields on the rule', async () => {
    const normalized = {
      ...artifactsRule,
      conditions: { prefix: 'script-review/artifacts/', suffix: null },
      abortMultipartUploadsTransition: null,
      storageClassTransitions: [],
    };
    const deps = dependencies([[defaultMultipartRule], [defaultMultipartRule, normalized]]);

    await syncScriptReviewLifecycle('preview', true, deps);

    expect(deps.log).toHaveBeenCalledWith(expect.stringMatching(/^VERIFIED preview: /u));
  });

  it.each([
    ['omits the rule', [defaultMultipartRule]],
    ['drops a preserved rule', [artifactsRule]],
    ['keeps a drifted rule', [defaultMultipartRule, { ...artifactsRule, enabled: false }]],
  ])('fails when the readback %s', async (_case, readback) => {
    const deps = dependencies([[defaultMultipartRule], readback]);

    await expect(syncScriptReviewLifecycle('preview', true, deps)).rejects.toThrow('readback does not match');
    expect(deps.log).not.toHaveBeenCalledWith(expect.stringContaining('VERIFIED'));
  });

  it('never writes when another rule could expire formal reports', async () => {
    const deps = dependencies([[{
      id: 'expire-packages',
      enabled: false,
      conditions: { prefix: 'packages/' },
      deleteObjectsTransition: { condition: { type: 'Age', maxAge: 86_400 } },
    }]]);

    await expect(syncScriptReviewLifecycle('preview', true, deps)).rejects.toThrow('expire-packages');
    expect(deps.writeRules).not.toHaveBeenCalled();
  });

  it.each([
    [['preview'], { target: 'preview', apply: false }],
    [['production', '--apply'], { target: 'production', apply: true }],
  ])('accepts %j', (arguments_, selection) => {
    expect(parseStorageSyncSelection(arguments_, 'The Script Review lifecycle sync')).toEqual(selection);
  });

  it.each([
    [[]],
    [['staging']],
    [['--apply']],
    [['--apply', 'preview']],
    [['preview', '--force']],
    [['preview', '--apply', 'extra']],
  ])('rejects %j', (arguments_) => {
    expect(() => parseStorageSyncSelection(arguments_, 'The Script Review lifecycle sync'))
      .toThrow('The Script Review lifecycle sync requires preview or production and optional --apply');
  });
});

describe('Cloudflare lifecycle client', () => {
  const accountId = 'a'.repeat(32);
  const token = 'secret-token';
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/daoyuan-workshop-private/lifecycle`;

  function client(body: unknown, status = 200) {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body, { status }));
    return { fetch, lifecycle: createCloudflareLifecycleClient({ accountId, bucket: 'daoyuan-workshop-private', token, fetch }) };
  }

  it('reads the bucket rules from the R2 lifecycle endpoint', async () => {
    const { fetch, lifecycle } = client({ success: true, errors: [], messages: [], result: { rules: [defaultMultipartRule] } });

    await expect(lifecycle.readRules()).resolves.toEqual([defaultMultipartRule]);
    const [requestUrl, init] = fetch.mock.calls[0]!;
    expect(requestUrl).toBe(url);
    expect(init).toMatchObject({ method: 'GET', headers: { Authorization: `Bearer ${token}` } });
  });

  it('replaces the bucket rules with one PUT', async () => {
    const { fetch, lifecycle } = client({ success: true, errors: [], messages: [], result: {} });

    await lifecycle.writeRules([defaultMultipartRule, artifactsRule]);

    const [requestUrl, init] = fetch.mock.calls[0]!;
    expect(requestUrl).toBe(url);
    expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(init!.body as string)).toEqual({ rules: [defaultMultipartRule, artifactsRule] });
  });

  it('reports Cloudflare errors without the token', async () => {
    const { lifecycle } = client({ success: false, errors: [{ code: 10_000, message: 'Authentication error' }] }, 403);

    const failure = await lifecycle.readRules().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('10000: Authentication error');
    expect((failure as Error).message).not.toContain(token);
  });
});
