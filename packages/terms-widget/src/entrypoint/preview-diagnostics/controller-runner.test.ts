import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seams = vi.hoisted(() => ({
  findParent: vi.fn(),
  findTavernParent: vi.fn(),
  installCleanup: vi.fn(),
  load: vi.fn(),
  mountView: vi.fn(),
}));

vi.mock('@daoyuan/ui/embed/parent-window', () => ({ findAccessibleParentWindow: seams.findParent }));
vi.mock('../../adapters/silly-tavern/tavern-window-bridge', () => ({
  findAccessibleParentTavernWindow: seams.findTavernParent,
}));
vi.mock('../loader-core', () => ({ loadTermWidget: seams.load }));
vi.mock('./view', () => ({
  installPreviewDiagnosticsCleanup: seams.installCleanup,
  mountPreviewDiagnosticsView: seams.mountView,
}));

import { runPreviewTermWidgetLoader } from './controller';

let retry: (() => void | Promise<void>) | undefined;
let dispose: (() => void) | undefined;
let states: Array<{ status: string; stages: string[] }>;

beforeEach(() => {
  vi.clearAllMocks();
  retry = undefined;
  dispose = undefined;
  states = [];
  seams.findParent.mockReturnValue(undefined);
  seams.findTavernParent.mockReturnValue(undefined);
  seams.installCleanup.mockImplementation((_window: Window, cleanup: () => void) => { dispose = cleanup; });
  seams.mountView.mockImplementation(async ({ onRetry }: { onRetry: () => void | Promise<void> }) => {
    retry = onRetry;
    return {
      bubble: document.createElement('button'),
      render(snapshot: { state: { loaderStatus: string; errors: readonly { stage: string }[] } }) {
        states.push({ status: snapshot.state.loaderStatus, stages: snapshot.state.errors.map(({ stage }) => stage) });
      },
      dispose: vi.fn(),
    };
  });
  window.fetch = vi.fn(async () => new Response('not a term index'));
});

afterEach(() => dispose?.());

describe('runPreviewTermWidgetLoader', () => {
  it('records the failed initial load and coalesces retry clicks into one settled loader run', async () => {
    seams.load.mockRejectedValueOnce(new Error('runtime unavailable'));

    await expect(runPreviewTermWidgetLoader({
      sourceWindow: window,
      runtimeUrl: 'https://cdn.example.test/widget.runtime.js',
      indexUrl: 'https://cdn.example.test/term-index/latest.json',
    })).rejects.toThrow('runtime unavailable');

    expect(states).toContainEqual({ status: 'error', stages: ['loader'] });
    expect(retry).toBeTypeOf('function');

    let resolveLoad: (() => void) | undefined;
    seams.load.mockImplementationOnce(async ({ observer }: {
      observer?: (event: { type: string; instance?: { id: string } }) => void;
    }) => {
      observer?.({ type: 'install-started' });
      await new Promise<void>((resolve) => { resolveLoad = resolve; });
      observer?.({ type: 'install-completed', instance: { id: 'retry-instance' } });
    });

    const first = retry!();
    const second = retry!();
    await Promise.resolve();
    expect(seams.load).toHaveBeenCalledTimes(2);

    resolveLoad!();
    await Promise.all([first, second]);
    expect(states.at(-1)?.status).toBe('complete');
  });
});
