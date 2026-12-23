import { HostOperationEndedError } from '@daoyuan/tavern-runtime/host-operations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

const seams = vi.hoisted(() => ({
  findPage: vi.fn(),
  findParent: vi.fn(),
  installCleanup: vi.fn(),
  load: vi.fn(),
  mountView: vi.fn(),
}));

vi.mock('@daoyuan/embed/host/parent-window', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/embed/host/parent-window')>(),
  findAccessibleParentWindow: seams.findParent,
  findTavernPageWindow: seams.findPage,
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
  seams.findPage.mockReturnValue(undefined);
  seams.findParent.mockReturnValue(undefined);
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

afterEach(() => {
  dispose?.();
});

const loaderOptions = {
  sourceWindow: window,
  runtimeUrl: 'https://cdn.example.test/widget.runtime.js',
  indexUrl: 'https://cdn.example.test/term-index/latest.json',
};

/** Term index probes that settle only when aborted; returns their signals. */
function pendingIndexProbes(): AbortSignal[] {
  const signals: AbortSignal[] = [];
  window.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    const signal = init!.signal!;
    signals.push(signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  return signals;
}

describe('runPreviewTermWidgetLoader', () => {
  it('keeps the panel on the Tavern page and ends it with the script frame that opened it', async () => {
    const source = document.createElement('iframe');
    document.body.append(source);
    const sourceWindow = source.contentWindow!;
    seams.findPage.mockReturnValue(window);
    seams.load.mockResolvedValueOnce(undefined);
    await runPreviewTermWidgetLoader({ ...loaderOptions, sourceWindow });
    expect(seams.mountView).toHaveBeenCalledWith(expect.objectContaining({ targetWindow: window }));
    expect(seams.installCleanup).toHaveBeenCalledWith(window, expect.any(Function));
    const view = await seams.mountView.mock.results[0]!.value as { dispose: ReturnType<typeof vi.fn> };
    expect(view.dispose).not.toHaveBeenCalled();
    sourceWindow.dispatchEvent(new Event('pagehide'));
    expect(view.dispose).toHaveBeenCalledOnce();
    source.remove();
  });

  it('records the failed initial load and coalesces retry clicks into one settled loader run', async () => {
    const unavailable = new Error('runtime unavailable');
    seams.load.mockRejectedValueOnce(unavailable);

    await expect(runPreviewTermWidgetLoader({
      sourceWindow: window,
      runtimeUrl: 'https://cdn.example.test/widget.runtime.js',
      indexUrl: 'https://cdn.example.test/term-index/latest.json',
    })).rejects.toBe(unavailable);

    expect(states).toContainEqual({ status: 'error', stages: ['loader'] });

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

  it('supersedes the running index probe on retry and ends it on dispose', async () => {
    seams.load.mockResolvedValue(undefined);
    const signals = pendingIndexProbes();

    await runPreviewTermWidgetLoader(loaderOptions);
    await retry!();

    expect(signals).toHaveLength(2);
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
    dispose!();
    expect(signals[1]!.aborted).toBe(true);
    expect(states.flatMap(({ stages }) => stages)).not.toContain('term index');
  });

  it('records an index probe that exceeds its deadline', async () => {
    const clock = createVirtualTimers();
    seams.load.mockResolvedValue(undefined);
    const probes = pendingIndexProbes();

    await runPreviewTermWidgetLoader({ ...loaderOptions, timers: clock.port });
    await vi.waitFor(() => expect(probes).toHaveLength(1));
    clock.advance(14_999);
    expect(probes[0]!.aborted).toBe(false);
    clock.advance(1);

    expect(probes[0]!.aborted).toBe(true);
    await vi.waitFor(() => expect(states.at(-1)?.stages).toEqual(['term index']));
  });

  it('refreshes the panel every 1.5 seconds until it is disposed', async () => {
    const clock = createVirtualTimers();
    seams.load.mockResolvedValue(undefined);
    pendingIndexProbes();

    await runPreviewTermWidgetLoader({ ...loaderOptions, timers: clock.port });
    const rendered = states.length;
    clock.advance(1_499);
    expect(states).toHaveLength(rendered);
    clock.advance(1);
    expect(states).toHaveLength(rendered + 1);
    clock.advance(1_500);
    expect(states).toHaveLength(rendered + 2);

    dispose!();
    clock.advance(3_000);
    expect(states).toHaveLength(rendered + 2);
  });

  it('does not record a load that ended with its frame as a loader failure', async () => {
    const ending = new HostOperationEndedError('disposed');
    seams.load.mockRejectedValueOnce(ending);

    await expect(runPreviewTermWidgetLoader(loaderOptions)).rejects.toBe(ending);

    expect(states.flatMap(({ stages }) => stages)).not.toContain('loader');
  });
});
