import { afterEach, describe, expect, it, vi } from 'vitest';

import { workshopScriptReview } from './provision';

const credentials = { accountId: 'a'.repeat(32), apiToken: 'test-token-value' };
const context = { workspaceRoot: '/nonexistent', repositoryRoot: '/nonexistent', environment: {}, log: () => undefined, signal: new AbortController().signal };

afterEach(() => vi.unstubAllGlobals());

describe('workshopScriptReview', () => {
  it('plans an appended lifecycle rule without writing on a dry run', async () => {
    const fetch = vi.fn(async () => Response.json({ success: true, errors: [], result: { rules: [] } }));
    vi.stubGlobal('fetch', fetch);
    const result = await workshopScriptReview.syncLifecycle({ target: 'preview', apply: false, credentials }, context);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toEqual([expect.any(String), expect.objectContaining({ method: 'GET' })]);
    expect(result).toEqual({
      target: 'preview',
      bucketName: 'daoyuan-workshop-preview-private',
      ruleId: 'script-review-artifacts-expire-90d',
      state: 'drift',
      change: 'append',
      ruleCount: 1,
    });
  });
});
