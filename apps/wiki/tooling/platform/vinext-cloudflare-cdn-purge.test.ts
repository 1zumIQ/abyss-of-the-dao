// @vitest-environment node

import { CloudflareCdnCacheAdapter } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { describe, expect, it, vi } from 'vitest';

function revalidate(purge: () => Promise<unknown>, tags: string | string[] = 'public-pages') {
  return runWithExecutionContext(
    { cache: { purge }, waitUntil() {} },
    () => new CloudflareCdnCacheAdapter().revalidateTag(tags),
  );
}

describe('Cloudflare CDN purge acceptance', () => {
  it('completes only after the provider accepts the requested tags', async () => {
    const purge = vi.fn(async () => ({ success: true, errors: [] }));

    await expect(revalidate(purge, ['public-pages', 'rankings'])).resolves.toBeUndefined();

    expect(purge).toHaveBeenCalledExactlyOnceWith({ tags: ['public-pages', 'rankings'] });
  });

  it('rejects an unsuccessful result with numeric diagnostics and no provider messages', async () => {
    const failure = revalidate(async () => ({
      success: false,
      errors: [{ code: 10001, message: 'private upstream diagnostic' }],
    }));

    await expect(failure).rejects.toMatchObject({ name: 'CloudflareCachePurgeError' });
    await expect(failure).rejects.toThrow('10001');
    await expect(failure).rejects.not.toThrow('private upstream diagnostic');
  });

  it.each([undefined, null, {}, { success: 'true' }, { success: false, errors: [] }])(
    'rejects a result without explicit acceptance: %j',
    async result => {
      await expect(revalidate(async () => result)).rejects.toMatchObject({
        name: 'CloudflareCachePurgeError',
      });
    },
  );

  it('bounds provider diagnostics and excludes nonnumeric error codes', async () => {
    const errors = [
      { code: 'private code', message: 'private diagnostic' },
      { code: Number.NaN },
      { code: 10001 },
      ...Array.from({ length: 30 }, () => ({ code: 10002 })),
      { code: 99999 },
    ];
    const failure = revalidate(async () => ({ success: false, errors }));

    await expect(failure).rejects.toThrow('10001');
    await expect(failure).rejects.not.toThrow(/private|NaN|99999/u);
  });

  it('propagates provider exceptions without replacing or retrying them', async () => {
    const error = new Error('Unable to purge. Internal error.');
    const purge = vi.fn(async () => { throw error; });

    await expect(revalidate(purge)).rejects.toBe(error);

    expect(purge).toHaveBeenCalledOnce();
  });

  it('does not invoke purge for an empty tag list', async () => {
    const purge = vi.fn(async () => ({ success: true, errors: [] }));

    await expect(revalidate(purge, [])).resolves.toBeUndefined();

    expect(purge).not.toHaveBeenCalled();
  });

  it('retains local execution without a Workers Cache context', async () => {
    await expect(new CloudflareCdnCacheAdapter().revalidateTag('public-pages'))
      .resolves.toBeUndefined();
  });
});
