// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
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

/** The installation deadline's clock; it moves only when a test advances it. */
let timers: VirtualTimers;

beforeEach(() => {
  timers = createVirtualTimers();
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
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
  tavernParent(localMode);
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy, timers: timers.port }).catch((error: unknown) => error);
  const error = new WindowModuleLoadError('https://cdn.daoyuan.example/daoyuan-applause.js');

  settleParentImport({ evaluated: false, error });

  // No timer advances: the failure does not wait for the installation deadline.
  await expect(initialized).resolves.toBe(error);
  expect(timers.pending()).toBe(0);
});

it('resolves only once the Tavern page has registered the element', async () => {
  const parent = tavernParent(false);
  const resolved = vi.fn();
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy, timers: timers.port }).then(resolved);

  settleParentImport({ evaluated: true, module: {} });
  timers.advance(100);
  expect(resolved).not.toHaveBeenCalled();
  parent.customElements.define(DAOYUAN_APPLAUSE_TAG, class extends parent.HTMLElement {});
  timers.advance(10);

  await initialized;
  expect(resolved).toHaveBeenCalledOnce();
});

it.each([
  ['evaluates without registering', true],
  ['never reports evaluation', false],
])('fails at the deadline when the Tavern page module %s', async (_case, evaluated) => {
  tavernParent(false);
  const initialized = initializeDaoyuanApplauseWidget({ versionPolicy, timers: timers.port });
  const rejection = expect(initialized).rejects.toThrow('Timed out');
  if (evaluated) settleParentImport({ evaluated, module: {} });

  timers.advance(4_000);

  await rejection;
  expect(timers.pending()).toBe(0);
});
