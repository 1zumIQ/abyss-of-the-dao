// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import {
  WindowModuleLoadError,
  importWindowModule,
  type WindowModuleOutcome,
} from '@daoyuan/embed/host/window-module';
import { DAOYUAN_APPLAUSE_TAG } from '../element';
import { initializeDaoyuanApplauseWidget } from './index';

// jsdom evaluates no modules; tests deliver the Tavern page's import outcome.
vi.mock('@daoyuan/embed/host/window-module', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/embed/host/window-module')>(),
  importWindowModule: vi.fn(),
}));

const versionPolicy = {
  defaultVersion: 'v52',
  normalizeVersion: (version: string) => version === 'v52' ? version : undefined,
};

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

function tavernParent(localMode: boolean): Window & typeof globalThis {
  document.body.innerHTML = `<script data-daoyuan-applause${localMode ? ' data-local-mode' : ''}></script><iframe></iframe>`;
  const parent = document.querySelector('iframe')!.contentWindow! as Window & typeof globalThis;
  parent.document.body.innerHTML = '<main id="chat"></main>';
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
  return parent;
}

function settleParentImport(outcome: WindowModuleOutcome): void {
  const [, , { onSettled }] = vi.mocked(importWindowModule).mock.calls.at(-1)!;
  onSettled(outcome);
}

it.each([
  ['element', false],
  ['surface runtime', true],
])('fails at once when the Tavern page cannot load the %s module', async (_case, localMode) => {
  vi.useFakeTimers();
  tavernParent(localMode);
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy }).catch((error: unknown) => error);
  const error = new WindowModuleLoadError('https://cdn.daoyuan.example/daoyuan-applause.js');

  settleParentImport({ evaluated: false, error });

  // No timer advances: the failure does not wait for the installation deadline.
  await expect(initialized).resolves.toBe(error);
  expect(vi.getTimerCount()).toBe(0);
});

it('resolves only once the Tavern page has registered the element', async () => {
  vi.useFakeTimers();
  const parent = tavernParent(false);
  const resolved = vi.fn();
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy }).then(resolved);

  settleParentImport({ evaluated: true, module: {} });
  await vi.advanceTimersByTimeAsync(100);
  expect(resolved).not.toHaveBeenCalled();
  parent.customElements.define(DAOYUAN_APPLAUSE_TAG, class extends parent.HTMLElement {});
  await vi.advanceTimersByTimeAsync(10);

  await initialized;
  expect(resolved).toHaveBeenCalledOnce();
});

it.each([
  ['evaluates without registering', true],
  ['never reports evaluation', false],
])('fails at the deadline when the Tavern page module %s', async (_case, evaluated) => {
  vi.useFakeTimers();
  tavernParent(false);
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy });
  const rejection = expect(initialized).rejects.toThrow('Timed out');
  if (evaluated) settleParentImport({ evaluated, module: {} });

  await vi.advanceTimersByTimeAsync(4_000);

  await rejection;
  expect(vi.getTimerCount()).toBe(0);
});
