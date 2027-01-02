/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import { Activity, StrictMode, useEffect, useState, type ReactNode } from 'react';
import * as TestClock from 'effect/testing/TestClock';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import type {
  WorkshopConsumerRegistrySessionPort,
  WorkshopConsumerRegistrySessionSnapshot,
} from '@daoyuan/registry/client';
import { createWorkshopConsumerRegistrySession } from '@daoyuan/registry/client/consumer-session';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';
import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registryMessages } from '@daoyuan/registry/messages';

import { createdAt, expiresAt, snapshotHandle } from '../../../../testing/snapshot-handle';

import { WorkshopConsumerRegistrySessionBoundary } from './WorkshopConsumerRegistryProvider';
import { useWorkshopConsumerRegistry } from './WorkshopConsumerRegistryContext';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

const LOADING: WorkshopConsumerRegistrySessionSnapshot = Object.freeze({
  status: 'loading',
  failureReason: null,
  registrySnapshotSource: null,
});
const CURRENT: WorkshopConsumerRegistrySessionSnapshot = Object.freeze({
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
});
const LAST_KNOWN_GOOD: WorkshopConsumerRegistrySessionSnapshot = Object.freeze({
  ...CURRENT,
  registrySnapshotSource: 'last-known-good',
});

/** An in-memory Registry session that publishes snapshots and counts its connections. */
function fakeSession(initial: WorkshopConsumerRegistrySessionSnapshot) {
  const listeners = new Set<() => void>();
  let snapshot = initial;
  const fake = {
    connects: 0,
    disconnects: 0,
    get connected() { return fake.connects > fake.disconnects; },
    publish(next: WorkshopConsumerRegistrySessionSnapshot) {
      snapshot = next;
      act(() => listeners.forEach((listener) => listener()));
    },
    port: {
      consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn(), packageName: vi.fn(), releaseIdentity: vi.fn() },
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      connect() {
        fake.connects += 1;
        return () => { fake.disconnects += 1; };
      },
      retry: async () => true,
      copyPinnedBytesForPreview: vi.fn(async () => (
        { descriptorBytes: new Uint8Array(), indexBytes: new Uint8Array() }
      )),
      cardManifest: vi.fn(async (_coreVersion: string): Promise<PublishedCardManifest | null> => null),
    } satisfies WorkshopConsumerRegistrySessionPort,
  };
  return fake;
}

/** A session factory that keeps every session it created, in order. */
function sessionFactory(initial: WorkshopConsumerRegistrySessionSnapshot = LOADING) {
  const sessions: Array<ReturnType<typeof fakeSession>> = [];
  return {
    sessions,
    createSession: () => {
      const session = fakeSession(initial);
      sessions.push(session);
      return session.port;
    },
  };
}

type BoundaryProps = Omit<Parameters<typeof WorkshopConsumerRegistrySessionBoundary>[0], 'children'>;

const clock = installEffectTestClock();

function renderRegistry(props: BoundaryProps, { strict = false, runner }: { strict?: boolean; runner?: EffectRunner } = {}) {
  return renderHook(() => useWorkshopConsumerRegistry(), {
    wrapper: ({ children }: Readonly<{ children: ReactNode }>) => {
      const session = <WorkshopConsumerRegistrySessionBoundary {...props}>{children}</WorkshopConsumerRegistrySessionBoundary>;
      const boundary = (
        <clock.Provider>
          <ToastProvider>
            <LocaleProvider>
              {runner === undefined ? session : <EffectRunnerProvider runner={runner}>{session}</EffectRunnerProvider>}
            </LocaleProvider>
          </ToastProvider>
        </clock.Provider>
      );
      return strict ? <StrictMode>{boundary}</StrictMode> : boundary;
    },
  });
}

const settle = () => act(async () => Promise.resolve());

const staleWarning = () => screen.queryByRole('alertdialog', { hidden: true });

function dismissStaleWarning() {
  // The toast's close control is aria-hidden in jsdom, so it is found by its label rather than its role.
  fireEvent.click(within(staleWarning()!).getByLabelText(translate(uiMessages, 'en', 'close')));
}

describe('WorkshopConsumerRegistrySessionBoundary', () => {
  afterEach(() => {
    act(() => setClientLocale('en'));
  });

  it('connects one session on mount and releases it on unmount', async () => {
    const factory = sessionFactory();
    const view = renderRegistry({ createSession: factory.createSession });

    expect(factory.sessions).toHaveLength(1);
    expect(factory.sessions[0]?.connected).toBe(true);

    view.unmount();
    await settle();
    expect(factory.sessions[0]?.connected).toBe(false);
  });

  it('publishes the session status and snapshot source', () => {
    const factory = sessionFactory();
    const view = renderRegistry({ createSession: factory.createSession });
    expect(view.result.current).toMatchObject({ status: 'loading', registrySnapshotSource: null });

    factory.sessions[0]?.publish(CURRENT);

    expect(view.result.current).toMatchObject({ status: 'ready', registrySnapshotSource: 'current' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('warns while it shows last-known-good content', () => {
    const factory = sessionFactory(CURRENT);
    renderRegistry({ createSession: factory.createSession });

    factory.sessions[0]?.publish(LAST_KNOWN_GOOD);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(t('using_the_last_successfully_loaded_content'));
    expect(alert).toHaveTextContent(t('directory_updates_cannot_be_checked_right_now_the_last_successfully_lo'));
  });

  it('offers the failed check to copy beside the last-known-good warning', () => {
    const factory = sessionFactory(CURRENT);
    renderRegistry({ createSession: factory.createSession });

    factory.sessions[0]?.publish({
      ...LAST_KNOWN_GOOD, refreshFailure: { failureId: '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10', reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE' },
    });

    expect(within(staleWarning()!).getByRole('button', { name: /cop(y|ied)/iu, hidden: true })).toBeInTheDocument();
  });

  it('keeps a dismissed stale warning closed when the locale changes', () => {
    const factory = sessionFactory(LAST_KNOWN_GOOD);
    renderRegistry({ createSession: factory.createSession });

    dismissStaleWarning();
    act(() => setClientLocale('zh'));

    expect(staleWarning()).not.toBeInTheDocument();
  });

  it('warns again when the directory goes stale after recovering', () => {
    const factory = sessionFactory(LAST_KNOWN_GOOD);
    renderRegistry({ createSession: factory.createSession });
    dismissStaleWarning();

    factory.sessions[0]?.publish(CURRENT);
    factory.sessions[0]?.publish(LAST_KNOWN_GOOD);

    expect(staleWarning()).toHaveTextContent(t('using_the_last_successfully_loaded_content'));
  });

  it.each(['stands', 'was dismissed'])('withdraws the last-known-good warning for good when the content expires while it %s', async (notice) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => { vi.restoreAllMocks(); });
    const { runner, advance, dispose } = makeTestRunner();
    onTestFinished(dispose);
    await runner.runPromiseExit(TestClock.setTime(createdAt));
    const load = vi.fn(async () => ({
      handle: snapshotHandle(
        decodeRegistryIndexWire({ schemaVersion: 1, cardManifests: [], packages: [] }),
        '1', 'a'.repeat(64), new Uint8Array([1]), new Uint8Array([2]),
      ),
      source: 'last-known-good' as const,
      refreshFailure: new WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE'),
    }));
    const createSession = () => createWorkshopConsumerRegistrySession({ createSnapshotClient: () => ({ load }), runner });
    const view = renderRegistry({ createSession });
    await waitFor(() => expect(staleWarning()).toHaveTextContent(t('using_the_last_successfully_loaded_content')));
    if (notice === 'was dismissed') dismissStaleWarning();

    await act(() => advance(expiresAt - createdAt));

    expect(view.result.current.status).toBe('expired');
    expect(staleWarning()).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledOnce();
  });

  it('creates and connects one session across a StrictMode replay, then releases it once', async () => {
    const factory = sessionFactory();
    const view = renderRegistry({ createSession: factory.createSession }, { strict: true });
    await settle();

    expect(factory.sessions).toHaveLength(1);
    expect(factory.sessions[0]).toMatchObject({ connects: 1, disconnects: 0 });

    view.unmount();
    await settle();
    expect(factory.sessions[0]).toMatchObject({ connects: 1, disconnects: 1 });
  });

  it('lends its one session to a preview read that starts before the boundary connects', async () => {
    const factory = sessionFactory();
    function PreviewReader() {
      const { copyPinnedBytesForPreview } = useWorkshopConsumerRegistry();
      useEffect(() => { void copyPinnedBytesForPreview(); }, [copyPinnedBytesForPreview]);
      return null;
    }
    render(
      <WorkshopConsumerRegistrySessionBoundary createSession={factory.createSession}>
        <PreviewReader />
      </WorkshopConsumerRegistrySessionBoundary>,
      { wrapper: ToastProvider },
    );
    await settle();

    expect(factory.sessions).toHaveLength(1);
    expect(factory.sessions[0]?.port.copyPinnedBytesForPreview).toHaveBeenCalledOnce();
    expect(factory.sessions[0]).toMatchObject({ connects: 1, disconnects: 0 });
  });

  it('publishes a changed failure identity even when the failure status and reason are unchanged', () => {
    const firstId = '69a0ae69-c45e-4e80-9e12-06e81c594f08';
    const nextId = 'cd8d11b8-32c3-4834-9d40-dbb828695e0b';
    const failed: WorkshopConsumerRegistrySessionSnapshot = {
      status: 'failed',
      failureReason: 'DESCRIPTOR_SOURCE_UNAVAILABLE',
      failure: { failureId: firstId },
      registrySnapshotSource: null,
    };
    const factory = sessionFactory(failed);
    const view = renderRegistry({ createSession: factory.createSession });
    expect(view.result.current.failure?.failureId).toBe(firstId);

    factory.sessions[0]?.publish({ ...failed, failure: { failureId: nextId } });

    expect(view.result.current.failure?.failureId).toBe(nextId);
  });

  it('fails clearly outside the consumer Registry boundary', () => {
    // The hook throws a plain Error with no code; its name is the stable part of the message.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useWorkshopConsumerRegistry())).toThrow(/useWorkshopConsumerRegistry/u);
  });
});

describe('WorkshopConsumerRegistrySessionBoundary under a preserved tree', () => {
  type Clients = Pick<ReturnType<typeof useWorkshopConsumerRegistry>, 'consumerRegistry'>;

  /** Holds local state and reports the clients it was handed, so a remount is observable. */
  function PreservedConsumer({ onClients }: Readonly<{ onClients(clients: Clients): void }>) {
    const { consumerRegistry } = useWorkshopConsumerRegistry();
    const [edited, setEdited] = useState(false);
    useEffect(() => {
      onClients({ consumerRegistry });
    }, [onClients, consumerRegistry]);
    return (
      <button type="button" onClick={() => setEdited(true)}>
        {edited ? 'edited' : 'untouched'}
      </button>
    );
  }

  /** Mounts the boundary inside an Activity, edits local state, then hides and shows the tree again. */
  async function hideAndShow() {
    const factory = sessionFactory();
    const clients: Clients[] = [];
    const recordClients = (next: Clients) => { clients.push(next); };
    const content = (
      <WorkshopConsumerRegistrySessionBoundary createSession={factory.createSession}>
        <PreservedConsumer onClients={recordClients} />
      </WorkshopConsumerRegistrySessionBoundary>
    );
    const view = render(<Activity mode="visible">{content}</Activity>, { wrapper: ToastProvider });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'untouched' }));

    view.rerender(<Activity mode="hidden">{content}</Activity>);
    await settle();
    const hiddenConnected = factory.sessions[0]?.connected;
    view.rerender(<Activity mode="visible">{content}</Activity>);
    await settle();
    return { clients, factory, hiddenConnected, view };
  }

  it('connects a fresh session after the hidden tree released the first', async () => {
    const { factory, hiddenConnected } = await hideAndShow();

    expect(hiddenConnected).toBe(false);
    expect(factory.sessions).toHaveLength(2);
    expect(factory.sessions[1]?.connected).toBe(true);
  });

  it('remounts the subtree with new client identities for the fresh session', async () => {
    const { clients } = await hideAndShow();

    expect(screen.getByRole('button', { name: 'untouched' })).toBeInTheDocument();
    expect(clients.at(-1)?.consumerRegistry).not.toBe(clients[0]?.consumerRegistry);
  });

  it('releases the fresh session when the tree unmounts', async () => {
    const { factory, view } = await hideAndShow();

    view.unmount();
    await settle();

    expect(factory.sessions[1]?.connected).toBe(false);
  });
});

describe('WorkshopConsumerRegistrySessionBoundary retention', () => {
  afterEach(() => {
    cleanup();
  });

  function retainedBoundary() {
    const factory = sessionFactory(CURRENT);
    const mount = (scopeKey: string | null) => renderRegistry({
      createSession: factory.createSession,
      retainMilliseconds: 1_000,
      scopeKey,
    });
    return { factory, mount };
  }

  it('keeps the connected session when the same identity returns within the grace period', async () => {
    const { factory, mount } = retainedBoundary();
    mount('account-a').unmount();
    await clock.advance(999);

    const returned = mount('account-a');
    await clock.advance(5_000);
    await settle();

    expect(returned.result.current.status).toBe('ready');
    expect(factory.sessions).toHaveLength(1);
    expect(factory.sessions[0]?.connected).toBe(true);
  });

  it('releases the session once the grace period ends, so the next boundary starts another', async () => {
    const { factory, mount } = retainedBoundary();
    mount('account-a').unmount();
    await clock.advance(1_000);

    expect(factory.sessions[0]?.connected).toBe(false);
    mount('account-a');
    expect(factory.sessions).toHaveLength(2);
  });

  it('never hands a retained session to a different identity and releases it at once', () => {
    const { factory, mount } = retainedBoundary();
    mount('account-a').unmount();

    mount('account-b');

    expect(factory.sessions).toHaveLength(2);
    expect(factory.sessions[0]?.connected).toBe(false);
    expect(factory.sessions[1]?.connected).toBe(true);
  });

  it('never hands a retained session to a boundary on another runner', async () => {
    const factory = sessionFactory(CURRENT);
    const props = { createSession: factory.createSession, retainMilliseconds: 1_000, scopeKey: 'account-a' };
    const other = makeTestRunner();
    try {
      renderRegistry(props).unmount();

      renderRegistry(props, { runner: other.runner });
      expect(factory.sessions).toHaveLength(2);
      expect(factory.sessions[0]?.connected).toBe(false);
      expect(factory.sessions[1]?.connected).toBe(true);
      cleanup();

      // The second session's grace period runs on its own boundary's runner.
      await other.advance(1_000);
      expect(factory.sessions[1]?.connected).toBe(false);
    } finally {
      cleanup();
      await other.dispose();
    }
  });
});
