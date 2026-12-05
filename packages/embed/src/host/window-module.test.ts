// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { importWindowModule, injectWindowModule } from './window-module';

// jsdom evaluates no module scripts. The Tavern Runtime transport browser suite
// covers evaluation, fetch failure and evaluation failure in Chromium and WebKit.
afterEach(() => {
  document.head.replaceChildren();
});

describe('injectWindowModule', () => {
  it('injects module source and caller-owned dataset', () => {
    const script = injectWindowModule(window, 'export {};', {
      appOrigin: 'https://preview.daoyuan.example',
      feature: 'enabled',
    });

    expect(document.querySelector('script[data-feature="enabled"]')).toBe(script);
    expect(script.type).toBe('module');
    expect(script.textContent).toBe('export {};');
    expect(script.dataset.appOrigin).toBe('https://preview.daoyuan.example');
  });
});

describe('importWindowModule', () => {
  it('inserts a module script carrying the caller-owned dataset', () => {
    importWindowModule(window, 'https://cdn.daoyuan.example/widget.js', {
      dataset: { appOrigin: 'https://preview.daoyuan.example', feature: 'enabled' },
      onSettled: vi.fn(),
    });

    const script = document.querySelector<HTMLScriptElement>('script[data-feature="enabled"]');
    expect(script?.type).toBe('module');
    expect(script?.dataset.appOrigin).toBe('https://preview.daoyuan.example');
  });

  it('throws when the host document refuses the script', () => {
    const refusal = new DOMException('The operation would yield an incorrect node tree.', 'HierarchyRequestError');
    const head = document.createElement('head');
    vi.spyOn(head, 'append').mockImplementation(() => { throw refusal; });
    const targetWindow = { document: { defaultView: window, head, createElement: () => document.createElement('script') } };

    expect(() => importWindowModule(targetWindow as unknown as Window, 'https://cdn.daoyuan.example/widget.js', {
      onSettled: vi.fn(),
    })).toThrow(refusal);
  });
});
