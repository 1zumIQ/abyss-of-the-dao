import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  resetEmbedDocumentPrefetchState,
  scheduleEmbedDocumentPrefetch,
} from './embed-document-prefetch';

function appendHostNonceScript(nonce = 'host-csp-nonce'): HTMLScriptElement {
  const script = document.createElement('script');
  script.nonce = nonce;
  script.setAttribute('data-test-host-nonce', '');
  document.head.append(script);
  return script;
}

function overrideSpeculationRulesSupport(supported: boolean): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLScriptElement, 'supports');
  Object.defineProperty(window.HTMLScriptElement, 'supports', {
    configurable: true,
    value: jest.fn((type: string) => type === 'speculationrules' && supported),
  });

  return () => {
    if (descriptor) {
      Object.defineProperty(window.HTMLScriptElement, 'supports', descriptor);
      return;
    }

    delete (window.HTMLScriptElement as { supports?: unknown }).supports;
  };
}

async function runScheduledTimers(): Promise<void> {
  jest.runOnlyPendingTimers();
  await Promise.resolve();
}

describe('embed document prefetch strategy', () => {
  beforeEach(() => {
    resetEmbedDocumentPrefetchState();
    document.head.innerHTML = '';
  });

  afterEach(() => {
    resetEmbedDocumentPrefetchState();
    document.head.innerHTML = '';
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reuses a host CSP nonce when scheduling a speculation-rules prefetch', async () => {
    const restoreSpeculationRules = overrideSpeculationRulesSupport(true);
    try {
      appendHostNonceScript();
      jest.useFakeTimers();

      scheduleEmbedDocumentPrefetch(document, 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA');
      await runScheduledTimers();

      const script = document.head.querySelector<HTMLScriptElement>('script[type="speculationrules"][data-dao-embed-prefetch]');
      expect(script).not.toBeNull();
      expect(script?.nonce).toBe('host-csp-nonce');
      expect(JSON.parse(script?.textContent ?? '{}')).toEqual({
        prefetch: [
          {
            source: 'list',
            urls: ['https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA'],
          },
        ],
      });
      expect(document.head.querySelector('link[data-dao-embed-prefetch]')).toBeNull();
    } finally {
      restoreSpeculationRules();
    }
  });

  it('falls back to a legacy link hint when speculation rules cannot reuse a host nonce', async () => {
    const restoreSpeculationRules = overrideSpeculationRulesSupport(true);
    try {
      jest.useFakeTimers();

      scheduleEmbedDocumentPrefetch(document, 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E6%9C%88');
      await runScheduledTimers();

      const link = document.head.querySelector<HTMLLinkElement>('link[data-dao-embed-prefetch]');
      expect(link).not.toBeNull();
      expect(link?.rel).toBe('prefetch');
      expect(link?.as).toBe('document');
      expect(link?.href).toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E6%9C%88');
      expect(document.head.querySelector('script[type="speculationrules"][data-dao-embed-prefetch]')).toBeNull();
    } finally {
      restoreSpeculationRules();
    }
  });

  it('allows the same href to be prefetched again after the widget state resets', async () => {
    const href = 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E6%9C%88';
    jest.useFakeTimers();

    scheduleEmbedDocumentPrefetch(document, href);
    await runScheduledTimers();

    expect(document.head.querySelectorAll('link[data-dao-embed-prefetch]')).toHaveLength(1);

    document.head.innerHTML = '';
    resetEmbedDocumentPrefetchState();

    scheduleEmbedDocumentPrefetch(document, href);
    await runScheduledTimers();

    expect(document.head.querySelectorAll('link[data-dao-embed-prefetch]')).toHaveLength(1);
  });
});
