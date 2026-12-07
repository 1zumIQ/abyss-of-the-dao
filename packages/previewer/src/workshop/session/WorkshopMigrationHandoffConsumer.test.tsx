/** @vitest-environment jsdom */

import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import {
  hasWorkshopMigrationHandoff,
  publishWorkshopMigrationHandoff,
  subscribeWorkshopMigrationHandoff,
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import * as toast from '@daoyuan/ui/toast';

import { WorkshopPreviewMigrationContext, type WorkshopPreviewMigration } from './WorkshopPreviewContexts';
import { WorkshopMigrationHandoffConsumer } from './WorkshopMigrationHandoffConsumer';

const READY_BRIDGE = { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true } as const;

function renderConsumer(migration: WorkshopPreviewMigration) {
  function consumer(ready: boolean) {
    const preview = createPreviewContextFixture({}, {
      tavern: {
        bridge: ready ? READY_BRIDGE : { status: 'unavailable' },
        operation: { status: 'idle' },
        snapshotAvailable: false,
      },
    });
    return (
      <toast.ToastProvider>
        <WorkshopPreviewMigrationContext.Provider value={migration}>
          <WorkshopMigrationHandoffConsumer preview={preview} />
        </WorkshopPreviewMigrationContext.Provider>
      </toast.ToastProvider>
    );
  }
  const view = render(consumer(true), { reactStrictMode: true });
  return { unmount: view.unmount, setReady: (ready: boolean) => view.rerender(consumer(ready)) };
}

const handoff = {
  sourceLabel: 'Bob',
  packages: [{ packageId: 'mod:pub.one', displayName: 'One' }, { packageId: 'mod:pub.two', displayName: 'Two' }],
  bridgeReleaseId: 'release-1',
  bridgeGeneration: 1,
};

const second = { ...handoff, sourceLabel: 'Carol' };
const completed = { status: 'completed', added: ['One', 'Two'], failed: [] } as const;

function startMigration() {
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const first = new Promise<typeof completed>((resolve, reject) => {
    finish = () => resolve(completed);
    fail = reject;
  });
  const migratePackages = vi.fn<WorkshopPreviewMigration['migratePackages']>()
    .mockReturnValueOnce(first)
    .mockResolvedValue(completed);
  publishWorkshopMigrationHandoff(handoff);
  return { ...renderConsumer({ migratePackages }), migratePackages, finish, fail };
}

afterEach(() => { takeWorkshopMigrationHandoff(); });

// The consumer's catalog is private to it, so its toast is read by the copy that interpolates the source and counts.
describe('Workshop migration handoff consumer', () => {
  const partly = () => vi.fn<WorkshopPreviewMigration['migratePackages']>(async () => ({
    status: 'completed',
    added: ['One'],
    failed: ['Two'],
  }));

  it('reports which extensions it added and which it did not', async () => {
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: partly() });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent('Some extensions from Bob weren’t added'));
    expect(toast).toHaveTextContent('1 of 2 added. Not added: Two.');
  });

  it('takes a handoff once, so a remount never repeats it', async () => {
    const migratePackages = partly();
    publishWorkshopMigrationHandoff(handoff);
    const view = renderConsumer({ migratePackages });
    await screen.findByRole('alertdialog', { hidden: true });
    view.unmount();
    renderConsumer({ migratePackages });
    expect(migratePackages).toHaveBeenCalledExactlyOnceWith(handoff);
  });

  it('explains a blocked migration instead of reporting copies', async () => {
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: async () => ({ status: 'blocked', reason: 'session-changed' }) });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent('Extensions not copied'));
    expect(toast).toHaveTextContent(/character or session changed/u);
  });

  it('notifies subscribers when a handoff becomes pending and when it is taken', () => {
    const snapshots: boolean[] = [];
    const unsubscribe = subscribeWorkshopMigrationHandoff(() => snapshots.push(hasWorkshopMigrationHandoff()));
    publishWorkshopMigrationHandoff(handoff);
    takeWorkshopMigrationHandoff();
    takeWorkshopMigrationHandoff();
    unsubscribe();
    expect(snapshots).toEqual([true, false]);
  });

  it('finishes the first copy and starts the next, announcing each source in order', async () => {
    const showToast = vi.fn();
    const notifications = vi.spyOn(toast, 'useToast').mockReturnValue({ showToast, closeToast: vi.fn() });
    onTestFinished(() => notifications.mockRestore());
    const { migratePackages, finish } = startMigration();
    act(() => publishWorkshopMigrationHandoff(second));
    expect(migratePackages).toHaveBeenCalledExactlyOnceWith(handoff);

    await act(async () => finish());

    expect(migratePackages.mock.calls).toEqual([[handoff], [second]]);
    expect(hasWorkshopMigrationHandoff()).toBe(false);
    expect(showToast.mock.calls.map(([{ tone, message }]) => [tone, message])).toEqual([
      ['info', expect.stringContaining(handoff.sourceLabel)],
      ['success', expect.stringContaining(handoff.sourceLabel)],
      ['info', expect.stringContaining(second.sourceLabel)],
      ['success', expect.stringContaining(second.sourceLabel)],
    ]);
  });

  it('copies only the latest untaken source after a running copy finishes', async () => {
    const { migratePackages, finish } = startMigration();
    const third = { ...handoff, sourceLabel: 'Dana' };
    act(() => publishWorkshopMigrationHandoff(second));
    act(() => publishWorkshopMigrationHandoff(third));

    await act(async () => finish());

    expect(migratePackages.mock.calls).toEqual([[handoff], [third]]);
  });

  it('takes the next source even when the running copy rejects', async () => {
    const { migratePackages, fail } = startMigration();
    act(() => publishWorkshopMigrationHandoff(second));

    await act(async () => fail(new Error('Read failed')));

    expect(migratePackages.mock.calls).toEqual([[handoff], [second]]);
    expect(hasWorkshopMigrationHandoff()).toBe(false);
  });

  it('leaves the next source pending until the session is ready again', async () => {
    const { migratePackages, finish, setReady } = startMigration();
    act(() => publishWorkshopMigrationHandoff(second));
    setReady(false);
    await act(async () => finish());
    expect(hasWorkshopMigrationHandoff()).toBe(true);

    await act(async () => setReady(true));

    expect(migratePackages.mock.calls).toEqual([[handoff], [second]]);
  });

  it('leaves the pending source for the next mount when the consumer unmounts during a copy', async () => {
    const { migratePackages, finish, unmount } = startMigration();
    act(() => publishWorkshopMigrationHandoff(second));
    unmount();
    await act(async () => finish());
    expect(hasWorkshopMigrationHandoff()).toBe(true);

    renderConsumer({ migratePackages });

    await waitFor(() => expect(migratePackages.mock.calls).toEqual([[handoff], [second]]));
  });
});
