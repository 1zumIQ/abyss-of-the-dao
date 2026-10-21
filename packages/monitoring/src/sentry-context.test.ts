/** @vitest-environment jsdom */

import { afterEach, expect, it, vi } from 'vitest';

import { readBrowserDiagnosticContext } from '@daoyuan/monitoring/sentry';

afterEach(() => vi.restoreAllMocks());

it('records embedding origins and visibility without host paths or credentials', () => {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(
    'http://host.example/private-chat?token=private#message',
  );
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const context = readBrowserDiagnosticContext(window);
  expect(context).toMatchObject({
    pageOrigin: window.location.origin,
    referrerOrigin: 'http://host.example',
    ancestorOrigins: [],
    documentVisibility: 'hidden',
  });
  expect(JSON.stringify(context)).not.toContain('private');
});

it('leaves a missing referrer unknown instead of inferring a host', () => {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('');
  expect(readBrowserDiagnosticContext(window).referrerOrigin).toBeUndefined();
});
