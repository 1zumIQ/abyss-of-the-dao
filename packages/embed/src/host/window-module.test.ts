// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { injectWindowModule } from './window-module';

describe('injectWindowModule', () => {
  it('injects module source and caller-owned dataset', async () => {
    await injectWindowModule(window, 'export {};', {
      appOrigin: 'https://preview.daoyuan.example',
      feature: 'enabled',
    });

    const script = document.querySelector<HTMLScriptElement>('script[data-feature="enabled"]');
    expect(script?.type).toBe('module');
    expect(script?.textContent).toBe('export {};');
    expect(script?.dataset.appOrigin).toBe('https://preview.daoyuan.example');
    script?.remove();
  });
});
