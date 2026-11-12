/** @vitest-environment jsdom */

import { act, cleanup as cleanupRenderedBoundaries, fireEvent, render, screen, within } from '@testing-library/react';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { Activity, StrictMode, useEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopConsumerRegistrySessionPort,
  WorkshopConsumerRegistrySessionSnapshot,
} from '@daoyuan/registry/client';

import {
  WorkshopConsumerRegistrySessionBoundary,
} from './WorkshopConsumerRegistryProvider';
import {
  useWorkshopConsumerRegistry,
} from './WorkshopConsumerRegistryContext';

import { ToastProvider } from '@daoyuan/ui/toast';
const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

function Probe() {
  const registry = useWorkshopConsumerRegistry();
  return (
    <output
      data-testid="registry"
      data-read-only={String(registry.readOnly)}
      data-source={registry.registrySnapshotSource ?? 'none'}
    >
      {registry.status}
    </output>
  );
}

function PreservedConsumerProbe({
  onIdentity,
}: Readonly<{
  onIdentity(
    consumerRegistry: ReturnType<
      typeof useWorkshopConsumerRegistry
    >['consumerRegistry'],
    releaseContent: ReturnType<
      typeof useWorkshopConsumerRegistry
    >['releaseContent'],
  ): void;
}>) {
  const registry = useWorkshopConsumerRegistry();
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    onIdentity(registry.consumerRegistry, registry.releaseContent);
  }, [onIdentity, registry.consumerRegistry, registry.releaseContent]);
  return (
    <button type="button" onClick={() => setDirty(true)}>
      {dirty ? 'dirty' : 'fresh'}
    </button>
  );
}

describe('WorkshopConsumerRegistrySessionBoundary', () => {
  it('eagerly connects one persistent session and publishes its read-only state', async () => {
    const listeners = new Set<() => void>();
    let snapshot: WorkshopConsumerRegistrySessionSnapshot = Object.freeze({
      status: 'loading',
      failureReason: null,
      registrySnapshotSource: null,
      readOnly: true,
    });
    const cleanup = vi.fn();
    const connect = vi.fn(() => cleanup);
    const session = {
      consumerRegistry: { query: vi.fn() },
      releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      connect,
      retry: vi.fn(async () => true),
      copyPinnedBytesForPreview: vi.fn(),
    } satisfies WorkshopConsumerRegistrySessionPort;
    const view = renderWithNotices(
      <LocaleProvider>
        <WorkshopConsumerRegistrySessionBoundary createSession={() => session}>
          <Probe />
        </WorkshopConsumerRegistrySessionBoundary>
      </LocaleProvider>,
    );

    expect(connect).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('registry')).toHaveTextContent('loading');
    expect(screen.getByTestId('registry')).toHaveAttribute(
      'data-read-only',
      'true',
    );

    act(() => {
      snapshot = Object.freeze({
        status: 'ready',
        failureReason: null,
        registrySnapshotSource: 'current',
        readOnly: false,
      });
      listeners.forEach((listener) => listener());
    });
    expect(screen.getByTestId('registry')).toHaveTextContent('ready');
    expect(screen.getByTestId('registry')).toHaveAttribute(
      'data-source',
      'current',
    );
    expect(screen.getByTestId('registry')).toHaveAttribute(
      'data-read-only',
      'false',
    );
    expect(screen.queryByText(
      /directory could not be updated/u,
    )).not.toBeInTheDocument();

    act(() => {
      snapshot = Object.freeze({
        status: 'ready',
        failureReason: null,
        registrySnapshotSource: 'last-known-good',
        readOnly: false,
      });
      listeners.forEach((listener) => listener());
    });
    expect(screen.getByRole('alert')).toHaveTextContent("Showing previously loaded content");
    expect(screen.getByRole('alert')).toHaveTextContent(/directory could not be updated/);

    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText('Close'));
    try {
      act(() => setClientLocale('zh'));
      expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    } finally {
      act(() => setClientLocale('en'));
    }
    act(() => {
      snapshot = { ...snapshot, registrySnapshotSource: 'current' };
      listeners.forEach((listener) => listener());
    });
    act(() => {
      snapshot = { ...snapshot, registrySnapshotSource: 'last-known-good' };
      listeners.forEach((listener) => listener());
    });
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent('Showing previously loaded content');

    view.unmount();
    await act(async () => Promise.resolve());
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('creates and connects once across StrictMode replay, then cleans up once', async () => {
    const cleanup = vi.fn();
    const connect = vi.fn(() => cleanup);
    const snapshot = Object.freeze({
      status: 'loading' as const,
      failureReason: null,
      registrySnapshotSource: null,
      readOnly: true,
    });
    const session = {
      consumerRegistry: { query: vi.fn() },
      releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe: () => () => undefined,
      connect,
      retry: vi.fn(async () => true),
      copyPinnedBytesForPreview: vi.fn(),
    } satisfies WorkshopConsumerRegistrySessionPort;
    const createSession = vi.fn(() => session);
    const view = renderWithNotices(
      <StrictMode>
        <WorkshopConsumerRegistrySessionBoundary
          createSession={createSession}
        >
          <Probe />
        </WorkshopConsumerRegistrySessionBoundary>
      </StrictMode>,
    );

    await act(async () => Promise.resolve());
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalled();

    view.unmount();
    await act(async () => Promise.resolve());
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('creates a fresh session after a completed preserved-tree cleanup', async () => {
    const snapshots = [
      Object.freeze({
        status: 'loading' as const,
        failureReason: null,
        registrySnapshotSource: null,
        readOnly: true,
      }),
      Object.freeze({
        status: 'loading' as const,
        failureReason: null,
        registrySnapshotSource: null,
        readOnly: true,
      }),
    ];
    const cleanups = [vi.fn(), vi.fn()];
    const connects = [
      vi.fn(() => cleanups[0]),
      vi.fn(() => cleanups[1]),
    ];
    const createSession = vi.fn(() => {
      const index = createSession.mock.calls.length - 1;
      const snapshot = snapshots[index] ?? snapshots[1];
      const connect = connects[index] ?? connects[1];
      return {
        consumerRegistry: { query: vi.fn() },
        releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
        getSnapshot: () => snapshot,
        getServerSnapshot: () => snapshot,
        subscribe: () => () => undefined,
        connect,
        retry: vi.fn(async () => true),
        copyPinnedBytesForPreview: vi.fn(),
      } satisfies WorkshopConsumerRegistrySessionPort;
    });
    const identities: Array<Readonly<{
      consumerRegistry: object;
      releaseContent: object;
    }>> = [];
    const recordIdentity = (
      consumerRegistry: object,
      releaseContent: object,
    ) => {
      identities.push({ consumerRegistry, releaseContent });
    };
    const content = (
      <WorkshopConsumerRegistrySessionBoundary createSession={createSession}>
        <PreservedConsumerProbe onIdentity={recordIdentity} />
      </WorkshopConsumerRegistrySessionBoundary>
    );
    const view = renderWithNotices(<Activity mode="visible">{content}</Activity>);
    await act(async () => Promise.resolve());
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(connects[0]).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'fresh' }));
    expect(screen.getByRole('button', { name: 'dirty' })).toBeInTheDocument();

    view.rerender(<Activity mode="hidden">{content}</Activity>);
    await act(async () => Promise.resolve());
    expect(cleanups[0]).toHaveBeenCalledTimes(1);

    view.rerender(<Activity mode="visible">{content}</Activity>);
    await act(async () => Promise.resolve());
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(connects[1]).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'fresh' })).toBeInTheDocument();
    expect(identities.length).toBeGreaterThanOrEqual(2);
    expect(identities.at(-1)?.consumerRegistry)
      .not.toBe(identities[0]?.consumerRegistry);
    expect(identities.at(-1)?.releaseContent)
      .not.toBe(identities[0]?.releaseContent);

    view.unmount();
    await act(async () => Promise.resolve());
    expect(cleanups[1]).toHaveBeenCalledTimes(1);
  });

  it('keeps the session through a grace period after its last boundary, never across identities', async () => {
    vi.useFakeTimers();
    try {
      const sessions: Array<{ cleanup: ReturnType<typeof vi.fn> }> = [];
      const createSession = vi.fn(() => {
        const cleanup = vi.fn();
        sessions.push({ cleanup });
        const snapshot = Object.freeze({
          status: 'ready' as const,
          failureReason: null,
          registrySnapshotSource: 'current' as const,
          readOnly: false,
        });
        return {
          consumerRegistry: { query: vi.fn() },
          releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
          getSnapshot: () => snapshot,
          getServerSnapshot: () => snapshot,
          subscribe: () => () => undefined,
          connect: () => cleanup,
          retry: vi.fn(async () => true),
          copyPinnedBytesForPreview: vi.fn(),
        } satisfies WorkshopConsumerRegistrySessionPort;
      });
      const mount = (scopeKey: string | null) => renderWithNotices(
        <WorkshopConsumerRegistrySessionBoundary
          createSession={createSession}
          retainMilliseconds={1_000}
          scopeKey={scopeKey}
        >
          <Probe />
        </WorkshopConsumerRegistrySessionBoundary>,
      );

      // Leaving for a route group without the boundary and returning in time
      // keeps the connected session.
      mount('account-a').unmount();
      await act(async () => vi.advanceTimersByTimeAsync(999));
      expect(sessions[0]?.cleanup).not.toHaveBeenCalled();
      const returned = mount('account-a');
      expect(screen.getByTestId('registry')).toHaveTextContent('ready');
      expect(createSession).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      expect(sessions[0]?.cleanup).not.toHaveBeenCalled();

      // Past the grace period the session is released and the next boundary
      // starts a new one.
      returned.unmount();
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(sessions[0]?.cleanup).toHaveBeenCalledTimes(1);
      const later = mount('account-a');
      expect(createSession).toHaveBeenCalledTimes(2);

      // A different identity never adopts the retained session and ends its
      // grace period immediately.
      later.unmount();
      mount('account-b');
      expect(createSession).toHaveBeenCalledTimes(3);
      expect(sessions[1]?.cleanup).toHaveBeenCalledTimes(1);
      expect(sessions[2]?.cleanup).not.toHaveBeenCalled();
    } finally {
      cleanupRenderedBoundaries();
      vi.useRealTimers();
    }
  });

  it('fails clearly outside the consumer Registry boundary', () => {
    expect(() => renderWithNotices(<Probe />)).toThrow(
      'useWorkshopConsumerRegistry must be used within',
    );
  });
});


it('publishes a changed failure identity even when the failure status and reason are unchanged', () => {
  const firstId = '69a0ae69-c45e-4e80-9e12-06e81c594f08';
  const nextId = 'cd8d11b8-32c3-4834-9d40-dbb828695e0b';
  let snapshot: WorkshopConsumerRegistrySessionSnapshot = {
    status: 'failed', failureReason: 'DESCRIPTOR_SOURCE_UNAVAILABLE',
    failureId: firstId, registrySnapshotSource: null, readOnly: true,
  };
  const listeners = new Set<() => void>();
  const session: WorkshopConsumerRegistrySessionPort = {
    consumerRegistry: { query: vi.fn() },
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    connect: () => () => undefined,
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
  function FailureIdentity() {
    return <output>{useWorkshopConsumerRegistry().failureId}</output>;
  }
  renderWithNotices(
    <WorkshopConsumerRegistrySessionBoundary createSession={() => session}>
      <FailureIdentity />
    </WorkshopConsumerRegistrySessionBoundary>,
  );
  expect(screen.getByText(firstId)).toBeInTheDocument();
  act(() => {
    snapshot = { ...snapshot, failureId: nextId };
    listeners.forEach((listener) => listener());
  });
  expect(screen.getByText(nextId)).toBeInTheDocument();
  expect(screen.queryByText(firstId)).not.toBeInTheDocument();
});
