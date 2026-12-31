import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopTavernStartupFailureCodec } from '@daoyuan/domain/tavern/discovery';

const activate = vi.fn<(reportingAvailable: boolean) => void>();
const loadedBridge = () => ({ activateBrowserWorkshopTavernBridgeForDocument: activate });
const unavailableBridge = (): never => {
  throw new TypeError('Failed to fetch dynamically imported module');
};

/** A fresh document: its module registry, bridge import and report latch. */
async function loadStartup(bridgeModule: () => object) {
  vi.resetModules();
  vi.doMock('@daoyuan/previewer/workshop/client/tavern-bridge', bridgeModule);
  return import('./tavern-bridge-startup');
}

function reportedFailures(postMessage: ReturnType<typeof vi.fn>) {
  return postMessage.mock.calls.flatMap(([message, targetOrigin]) => {
    const decoded = workshopTavernStartupFailureCodec.safeDecode(message);
    return decoded.success ? [{ reason: decoded.data.data.reason, targetOrigin }] : [];
  });
}

describe('Workshop Tavern bridge startup', () => {
  const postMessage = vi.fn();

  beforeEach(() => {
    activate.mockReset();
    postMessage.mockReset();
    vi.stubGlobal('window', { parent: { postMessage } });
  });

  afterEach(() => {
    vi.doUnmock('@daoyuan/previewer/workshop/client/tavern-bridge');
    vi.unstubAllGlobals();
  });

  it('loads the bridge module once per document and starts its lease', async () => {
    const bridgeModule = vi.fn(loadedBridge);
    const startup = await loadStartup(bridgeModule);
    startup.startWorkshopTavernBridgeForDocument(true);
    await expect(startup.loadWorkshopTavernBridge()).resolves.toBeDefined();

    expect(bridgeModule).toHaveBeenCalledOnce();
    expect(activate).toHaveBeenCalledWith(true);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('tells the Tavern host once that the bridge module cannot load', async () => {
    const startup = await loadStartup(unavailableBridge);
    startup.startWorkshopTavernBridgeForDocument(false);
    // The page part that did not load, unlike a host that is not connected.
    await expect(startup.loadWorkshopTavernBridge()).rejects.toMatchObject({
      _tag: 'ClientModuleLoadError', component: 'tavern_bridge', reason: 'module-load-failed',
    });
    // A later activation failure of the same document keeps the first reason.
    startup.reportWorkshopTavernBridgeStartupFailure('bridge-activation-failed');

    expect(reportedFailures(postMessage)).toEqual([
      { reason: 'bridge-unavailable', targetOrigin: '*' },
    ]);
    expect(activate).not.toHaveBeenCalled();
  });

  it('tells the Tavern host when the loaded bridge cannot start and raises why', async () => {
    const failure = new TypeError('Listener registration failed');
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    activate.mockImplementation(() => {
      throw failure;
    });
    const startup = await loadStartup(loadedBridge);
    startup.startWorkshopTavernBridgeForDocument(false);

    await vi.waitFor(() => expect(reportedFailures(postMessage)).toEqual([
      { reason: 'bridge-activation-failed', targetOrigin: '*' },
    ]));
    await vi.waitFor(() => expect(reportError).toHaveBeenCalledExactlyOnceWith(failure));
  });

  it('sends nothing from a top-level page', async () => {
    const page = { postMessage };
    vi.stubGlobal('window', Object.assign(page, { parent: page }));
    const startup = await loadStartup(unavailableBridge);

    await expect(startup.loadWorkshopTavernBridge()).rejects.toThrow();
    expect(postMessage).not.toHaveBeenCalled();
  });
});
