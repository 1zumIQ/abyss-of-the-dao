import { describe, expect, it } from 'vitest';

import { formatWikiFailureReport, wikiClientFailureHandle } from '@daoyuan/wiki-observability/client';

/** What a production Flight client hands an error boundary: a generic message and the digest the server recorded. */
function serverRenderedError(renderDigest: string): Error {
  return Object.assign(new Error('An error occurred in the Server Components render.'), { digest: renderDigest });
}

describe('Wiki failure handles', () => {
  it('offers to send a failure the browser raised', () => {
    expect(wikiClientFailureHandle(new Error('client render failed'), { operation: 'render_route' }).upload).toEqual(expect.any(Function));
  });

  it('names a server-rendered failure by its render digest and offers no send, as the server recorded it', () => {
    const error = serverRenderedError('3985550598');
    const handle = wikiClientFailureHandle(error, { operation: 'render_route' });

    const report = formatWikiFailureReport({ reference: handle.failureId, operation: 'render_route', error });

    expect(handle.upload).toBeNull();
    expect(report).toContain('Render digest: 3985550598');
    expect(report).not.toContain('Diagnostic ID');
  });
});
