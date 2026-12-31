/** @vitest-environment jsdom */

import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { translate } from '@daoyuan/i18n/core';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  hasWorkshopMigrationHandoff,
  publishWorkshopMigrationHandoff,
  subscribeWorkshopMigrationHandoff,
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { ToastProvider } from '@daoyuan/ui/toast';

import {
  WorkshopPreviewMigrationContext,
  type WorkshopPreviewMigration,
  type WorkshopPreviewMigrationOutcome,
} from './WorkshopPreviewContexts';
import { WorkshopMigrationHandoffConsumer, workshopMigrationHandoffMessages } from './WorkshopMigrationHandoffConsumer';
import { WORKSHOP_PREVIEW_UI_ERRORS } from './failure-policy';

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
      <ToastProvider>
        <WorkshopPreviewMigrationContext.Provider value={migration}>
          <WorkshopMigrationHandoffConsumer preview={preview} />
        </WorkshopPreviewMigrationContext.Provider>
      </ToastProvider>
    );
  }
  const view = render(consumer(true), { reactStrictMode: true });
  return { unmount: view.unmount, setReady: (ready: boolean) => view.rerender(consumer(ready)) };
}

const handoff = {
  sourceLabel: 'Bob',
  packages: [{ packageId: 'mod:pub.one', displayName: 'One' }, { packageId: 'mod:pub.two', displayName: 'Two' }],
  bridgeSession: { releaseId: 'release-1', generation: 1 },
};

const second = { ...handoff, sourceLabel: 'Carol' };
const completed = { status: 'completed', added: ['One', 'Two'], failed: [] } as const;

function startMigration(outcome: WorkshopPreviewMigrationOutcome = completed) {
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const first = new Promise<WorkshopPreviewMigrationOutcome>((resolve, reject) => {
    finish = () => resolve(outcome);
    fail = reject;
  });
  const migratePackages = vi.fn<WorkshopPreviewMigration['migratePackages']>()
    .mockReturnValueOnce(first)
    .mockResolvedValue(completed);
  publishWorkshopMigrationHandoff(handoff);
  return { ...renderConsumer({ migratePackages }), migratePackages, finish, fail };
}

afterEach(() => { takeWorkshopMigrationHandoff(); });

describe('Workshop migration handoff consumer', () => {
  const partly = () => vi.fn<WorkshopPreviewMigration['migratePackages']>(async () => ({
    status: 'completed',
    added: ['One'],
    failed: [{ displayName: 'Two', reason: 'core-incompatible' }],
  }));

  it('reports which extensions it added and which it did not', async () => {
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: partly() });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent('Some extensions from Bob weren’t added'));
    const reason = translate(workshopMigrationHandoffMessages, 'en', 'reason.core-incompatible');
    expect(toast).toHaveTextContent(`1 of 2 added. Not added: Two (${reason}).`);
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

  it('keeps a partial copy, its conflict and its diagnostics visible while the next source copies and finishes', async () => {
    const { migratePackages, finish } = startMigration({
      status: 'completed', added: ['One'], failed: [{ displayName: 'Two' }], dependencyConflict: true,
      failure: WORKSHOP_PREVIEW_UI_ERRORS.presetOnlyPackage,
    });
    let finishSecond!: () => void;
    migratePackages.mockImplementationOnce(() => new Promise((resolve) => {
      finishSecond = () => resolve(completed);
    }));
    act(() => publishWorkshopMigrationHandoff(second));
    expect(migratePackages).toHaveBeenCalledExactlyOnceWith(handoff);
    await act(async () => finish());

    const partial = screen.getByRole('alertdialog', { hidden: true });
    expect(partial).toHaveTextContent(translate(workshopMigrationHandoffMessages, 'en', 'dependencyConflict'));
    expect(partial).toHaveTextContent('Not added: Two.');
    const copyError = within(partial).getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics, hidden: true });
    expect(copyError).toBeVisible();
    const source = second.sourceLabel;
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      translate(workshopMigrationHandoffMessages, 'en', 'copying', { source }),
    );
    expect(hasWorkshopMigrationHandoff()).toBe(false);

    await act(async () => finishSecond());

    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      translate(workshopMigrationHandoffMessages, 'en', 'copied', { source }),
    );
    expect(copyError).toBeVisible();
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
    const record = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { migratePackages, fail } = startMigration();
    act(() => publishWorkshopMigrationHandoff(second));

    await act(async () => fail(new Error('Read failed')));

    expect(migratePackages.mock.calls).toEqual([[handoff], [second]]);
    expect(hasWorkshopMigrationHandoff()).toBe(false);
    // The rejection stays on screen with its own report.
    const blocked = screen.getByRole('alertdialog', { hidden: true });
    expect(blocked).toHaveTextContent(translate(workshopMigrationHandoffMessages, 'en', 'blocked'));
    expect(within(blocked).getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics, hidden: true })).toBeVisible();
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('session.local_preview_migrate_packages failed'), expect.objectContaining({ message: 'Read failed' }),
    );
    record.mockRestore();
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
