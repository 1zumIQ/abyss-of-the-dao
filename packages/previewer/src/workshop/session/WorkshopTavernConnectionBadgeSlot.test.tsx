/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type {
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import { ThemeProvider, useThemeMode } from '@daoyuan/ui/theme';

import { WorkshopTavernConnectionBadgeSlot } from './WorkshopTavernConnectionBadgeSlot';

const testState = vi.hoisted(() => ({
  bridge: null as WorkshopTavernBridgeClient | null,
  subscriberLoaded: vi.fn(),
  documentBridgeStarted: vi.fn<(reportingAvailable: boolean) => void>(),
}));

vi.mock('@daoyuan/previewer/workshop/client/tavern-bridge', () => ({
  activateBrowserWorkshopTavernBridgeForDocument: testState.documentBridgeStarted,
  getBrowserWorkshopTavernBridgeClient: () => {
    if (testState.bridge === null) throw new Error('Missing bridge fixture');
    return testState.bridge;
  },
}));

vi.mock('./TavernConnectionStatusSubscriber', async (importOriginal) => {
  testState.subscriberLoaded();
  return importOriginal<
    typeof import('./TavernConnectionStatusSubscriber')
  >();
});

const originalParentDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'parent',
);

function setWindowParent(value: unknown): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value,
  });
}

function restoreWindowParent(): void {
  if (originalParentDescriptor) {
    Object.defineProperty(window, 'parent', originalParentDescriptor);
  } else {
    Reflect.deleteProperty(window, 'parent');
  }
}

function createBridgeFixture(): Readonly<{
  bridge: WorkshopTavernBridgeClient;
  publish(state: WorkshopTavernBridgeState): void;
}> {
  let state: WorkshopTavernBridgeState = { status: 'unavailable' };
  const listeners = new Set<() => void>();
  const publish = (next: WorkshopTavernBridgeState): void => {
    state = next;
    for (const listener of listeners) listener();
  };
  const bridge: WorkshopTavernBridgeClient = {
    connect: vi.fn(() => {
      publish({ status: 'connecting' });
      return () => publish({ status: 'unavailable' });
    }),
    getSnapshot: () => state,
    getServerSnapshot: () => ({ status: 'unavailable' }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    captureSnapshot: vi.fn(),
    prepareApply: vi.fn(),
    applyPrepared: vi.fn(),
    cancelPrepared: vi.fn(),
    inspectInstallations: vi.fn(),
    prepareMaintenance: vi.fn(),
    prepareReset: vi.fn(),
    prepareGlobalReset: vi.fn(),
    applyMaintenance: vi.fn(),
    subscribeMutationTerminals: vi.fn(() => () => undefined),
    subscribeCancellations: vi.fn(() => () => undefined),
    dismissModal: vi.fn(),
  };
  return { bridge, publish };
}

function ThemeControl() {
  const { mode, toggleMode } = useThemeMode();
  return (
    <button type="button" onClick={toggleMode}>
      Current theme: {mode}
    </button>
  );
}

describe('WorkshopTavernConnectionBadgeSlot', () => {
  beforeEach(() => {
    restoreWindowParent();
    testState.bridge = null;
    testState.subscriberLoaded.mockClear();
    testState.documentBridgeStarted.mockClear();
  });

  afterEach(() => {
    restoreWindowParent();
    vi.unstubAllGlobals();
  });

  it('loads Tavern session controls only in embed mode', async () => {
    const fixture = createBridgeFixture();
    testState.bridge = fixture.bridge;

    const independent = render(<WorkshopTavernConnectionBadgeSlot reportingAvailable={false} />);
    await act(async () => Promise.resolve());
    expect(independent.container).toBeEmptyDOMElement();
    expect(testState.subscriberLoaded).not.toHaveBeenCalled();
    expect(fixture.bridge.connect).not.toHaveBeenCalled();
    independent.unmount();

    setWindowParent({ postMessage: () => undefined });
    render(<WorkshopTavernConnectionBadgeSlot reportingAvailable={false} />);

    await waitFor(() => expect(testState.subscriberLoaded)
      .toHaveBeenCalledTimes(1));
    await waitFor(() => expect(fixture.bridge.connect).toHaveBeenCalledTimes(1));
  });

  it('starts the document bridge itself in embed mode only', async () => {
    testState.bridge = createBridgeFixture().bridge;

    const independent = render(<WorkshopTavernConnectionBadgeSlot reportingAvailable />);
    await act(async () => Promise.resolve());
    expect(testState.documentBridgeStarted).not.toHaveBeenCalled();
    independent.unmount();

    setWindowParent({ postMessage: () => undefined });
    render(<WorkshopTavernConnectionBadgeSlot reportingAvailable />);
    await waitFor(() => expect(testState.documentBridgeStarted).toHaveBeenCalledWith(true));
  });

  // The labels belong to @daoyuan/workshop-client's shell catalog, which that
  // package does not export; this slot only has to follow the bridge state.
  it.each([
    [{ status: 'connecting' }, 'Connecting'],
    [{ status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true }, 'Connected'],
    [{ status: 'failed', reason: 'controller-incompatible', failure: {} }, 'Connection failed'],
    [{ status: 'invalidated', reason: 'closed', dismissible: true }, 'Connection expired'],
  ] satisfies ReadonlyArray<readonly [WorkshopTavernBridgeState, string]>)(
    'shows the %o bridge state in embed mode',
    async (state, label) => {
      const fixture = createBridgeFixture();
      testState.bridge = fixture.bridge;
      setWindowParent({ postMessage: () => undefined });
      render(<WorkshopTavernConnectionBadgeSlot reportingAvailable={false} />);
      await waitFor(() => expect(fixture.bridge.connect).toHaveBeenCalledTimes(1));

      act(() => fixture.publish(state));
      expect(screen.getByText(label)).toBeInTheDocument();
    },
  );

  it('shows nothing once the bridge becomes unavailable', async () => {
    const fixture = createBridgeFixture();
    testState.bridge = fixture.bridge;
    setWindowParent({ postMessage: () => undefined });
    const view = render(<WorkshopTavernConnectionBadgeSlot reportingAvailable={false} />);
    await waitFor(() => expect(fixture.bridge.connect).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.container.textContent).not.toBe(''));

    act(() => fixture.publish({ status: 'unavailable' }));
    expect(view.container.textContent).toBe('');
  });

  it('follows new Tavern themes without overriding local switches between them', async () => {
    const fixture = createBridgeFixture();
    testState.bridge = fixture.bridge;
    setWindowParent({ postMessage: () => undefined });
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })));
    // The provider's theme script arrives in server HTML. React warns once when this
    // client-only render creates it instead; any other console error still fails.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <ThemeProvider>
        <ThemeControl />
        <WorkshopTavernConnectionBadgeSlot reportingAvailable={false} />
      </ThemeProvider>,
    );

    await waitFor(() => expect(fixture.bridge.connect).toHaveBeenCalledTimes(1));
    act(() => {
      fixture.publish({
        status: 'ready',
        releaseId: 'release-1',
        generation: 1,
        dismissible: true,
        theme: 'dark',
      });
    });
    await screen.findByRole('button', { name: "Current theme: dark" });

    fireEvent.click(screen.getByRole('button', { name: "Current theme: dark" }));
    await screen.findByRole('button', { name: "Current theme: light" });

    fireEvent.click(screen.getByRole('button', { name: "Current theme: light" }));
    await screen.findByRole('button', { name: "Current theme: dark" });

    act(() => {
      fixture.publish({
        status: 'ready',
        releaseId: 'release-1',
        generation: 1,
        dismissible: true,
        theme: 'light',
      });
    });
    await screen.findByRole('button', { name: "Current theme: light" });
    expect(consoleError.mock.calls.filter(([message]) => (
      !String(message).startsWith('Encountered a script tag while rendering React component.')
    ))).toEqual([]);
  });
});
