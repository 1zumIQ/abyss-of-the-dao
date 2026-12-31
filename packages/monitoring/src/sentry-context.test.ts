/** @vitest-environment jsdom */

import { afterEach, expect, it, vi } from 'vitest';

import { readBrowserDiagnosticContext } from '@daoyuan/monitoring/sentry-event';

afterEach(() => vi.restoreAllMocks());

it('records embedding origins and visibility without host paths or credentials', () => {
  const privateValue = 'browser-context-test-sentinel';
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(
    `http://host.example/${privateValue}?token=${privateValue}#${privateValue}`,
  );
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const context = readBrowserDiagnosticContext(window);
  expect(context).toMatchObject({
    pageOrigin: window.location.origin,
    referrerOrigin: 'http://host.example',
    ancestorOrigins: [],
    documentVisibility: 'hidden',
  });
  expect(JSON.stringify(context)).not.toContain(privateValue);
});

it('leaves a missing referrer unknown instead of inferring a host', () => {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('');
  expect(readBrowserDiagnosticContext(window).referrerOrigin).toBeUndefined();
});

it('reports native SubtleCrypto from the runtime, not from an available fallback', () => {
  const capabilities = (target: unknown) => (
    readBrowserDiagnosticContext(target as Window).capabilities as Record<string, unknown>
  ).cryptoSubtle;
  const withCrypto = (crypto: unknown) => new Proxy(window, {
    get: (target, key) => (key === 'crypto' ? crypto : Reflect.get(target, key)),
  });
  expect(capabilities(withCrypto({ subtle: {} }))).toBe(true);
  expect(capabilities(withCrypto({ getRandomValues: () => undefined }))).toBe(false);
  expect(capabilities(withCrypto(undefined))).toBe(false);
});
