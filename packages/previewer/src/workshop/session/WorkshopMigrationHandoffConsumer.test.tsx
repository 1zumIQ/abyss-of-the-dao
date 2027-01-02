/** @vitest-environment jsdom */

import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  hasWorkshopMigrationHandoff,
  publishWorkshopMigrationHandoff,
  subscribeWorkshopMigrationHandoff,
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { ToastProvider } from '@daoyuan/ui/toast';

import { replaceMessages } from './useReplaceGuard';
import {
  WorkshopPreviewMigrationContext,
  type WorkshopPreviewMigration,
  type WorkshopPreviewMigrationOutcome,
} from './WorkshopPreviewContexts';
import { WorkshopMigrationHandoffConsumer, workshopMigrationHandoffMessages } from './WorkshopMigrationHandoffConsumer';
import { WORKSHOP_PREVIEW_UI_ERRORS } from './failure-policy';

const READY_BRIDGE = { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true } as const;

function renderConsumer(migration: WorkshopPreviewMigration, { undoDepth = 0 }: Readonly<{ undoDepth?: number }> = {}) {
  function consumer(ready: boolean) {
    const preview = createPreviewContextFixture({
      undoDepth, card: undoDepth > 0 ? { status: 'exact', coreVersion: '5.7.1' } : null,
    }, {
      tavern: {
        bridge: ready ? READY_BRIDGE : { status: 'unavailable' },
        operation: { status: 'idle' },
        snapshotAvailable: undoDepth > 0,
      },
    });
    return (
      <LocaleProvider>
        <ToastProvider>
          <WorkshopPreviewMigrationContext.Provider value={migration}>
            <WorkshopMigrationHandoffConsumer preview={preview} />
          </WorkshopPreviewMigrationContext.Provider>
        </ToastProvider>
      </LocaleProvider>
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
type Completed = Extract<WorkshopPreviewMigrationOutcome, { status: 'completed' }>;
const completion = (fields: Partial<Completed> = {}): Completed => ({
  status: 'completed', added: [], present: [], uninstalled: [], failed: [], dependencyConflict: false, ...fields,
});
const completed = completion({ added: ['One', 'Two'] });
const failedTwo = { packageId: 'mod:pub.two', displayName: 'Two' } as const;
type MessageKey = keyof typeof workshopMigrationHandoffMessages.en;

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

afterEach(() => {
  takeWorkshopMigrationHandoff();
  vi.unstubAllGlobals();
});

describe('Workshop migration handoff consumer', () => {
  const partly = () => vi.fn<WorkshopPreviewMigration['migratePackages']>(async () => completion({
    added: ['One'], failed: [{ ...failedTwo, reason: 'core-incompatible' }],
  }));

  const source = handoff.sourceLabel;
  const switches = (result: NonNullable<Completed['switches']>['result'], matched: number) => ({ requested: 3, matched, result });
  type Line = readonly [MessageKey, MessageParameters?];
  /** What each outcome leaves in the preview, in its own words: a notification that announces success only for something to save. */
  const outcomes: readonly (readonly [string, Completed, 'dialog' | 'alertdialog', readonly Line[], readonly MessageKey[]])[] = [
    ['everything added', completed, 'dialog', [['copied', { source }], ['added', { count: 2 }], ['review']], ['nothingToSave']],
    ['switches alone', completion({ switches: switches('staged', 3) }), 'dialog',
      [['copied', { source }], ['switches.staged', { source, matched: 3, requested: 3 }], ['review']], ['nothingToSave']],
    ['some of the switches', completion({ switches: switches('staged', 1) }), 'dialog',
      [['switches.staged', { source, matched: 1, requested: 3 }], ['review']], ['nothingToSave']],
    ['switches that already match', completion({ switches: switches('unchanged', 3) }), 'dialog',
      [['nothingCopied', { source }], ['switches.unchanged', { source, matched: 3, requested: 3 }], ['nothingToSave']], ['review']],
    ['no eligible switch and no package', completion({ switches: switches('unmatched', 0) }), 'dialog',
      [['nothingCopied', { source }], ['switches.unmatched'], ['nothingToSave']], ['review']],
    ['packages already present', completion({ present: ['One', 'Two'] }), 'dialog',
      [['nothingCopied', { source }], ['present', { count: 2 }], ['nothingToSave']], ['review']],
    ['a mixed result', completion({
      added: ['One'], present: ['Three'], uninstalled: ['Four'],
      failed: [{ ...failedTwo, reason: 'package-unknown' }], switches: switches('staged', 2),
    }), 'alertdialog', [
      ['partlyCopied', { source }], ['added', { count: 1 }], ['present', { count: 1 }], ['uninstalled', { names: 'Four' }], ['review'],
    ], ['nothingToSave']],
    ['only refused packages', completion({ failed: [{ ...failedTwo, reason: 'preset-only-package' }] }), 'alertdialog',
      [['nothingCopied', { source }], ['nothingToSave']], ['review']],
    ['a refused switch step', completion({ added: ['One'], switches: switches('not-applied', 2) }), 'alertdialog',
      [['partlyCopied', { source }], ['switches.not-applied'], ['review']], ['nothingToSave']],
    ['a dependency conflict', completion({ added: ['One'], dependencyConflict: true, switches: switches('held', 2) }), 'alertdialog',
      [['dependencyConflict'], ['conflictDetail'], ['switches.held']], ['review', 'nothingToSave']],
  ];

  it.each((['en', 'zh'] as const).flatMap(locale => outcomes.map(outcome => [locale, ...outcome] as const)))(
    'says in %s what the preview holds after %s', async (locale, _name, outcome, role, lines, absent) => {
      const m = ([key, parameters]: Line) => translate(workshopMigrationHandoffMessages, locale, key, parameters);
      act(() => setClientLocale(locale));
      try {
        publishWorkshopMigrationHandoff(handoff);
        renderConsumer({ migratePackages: async () => outcome });
        const toast = await screen.findByRole(role, { hidden: true });
        await waitFor(() => expect(toast).toHaveTextContent(m(lines[0]!)));
        for (const line of lines) expect(toast).toHaveTextContent(m(line));
        for (const key of absent) expect(toast).not.toHaveTextContent(m([key]));
      } finally {
        act(() => setClientLocale('en'));
      }
    });

  it('names each refused package with a reason the player can act on', async () => {
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: partly() });
    const toast = await screen.findByRole('alertdialog', { hidden: true });
    const reason = translate(workshopMigrationHandoffMessages, 'en', 'reason.core-incompatible');
    const names = translate(workshopMigrationHandoffMessages, 'en', 'failedReason', { name: 'Two', reason });
    await waitFor(() => expect(toast).toHaveTextContent(translate(workshopMigrationHandoffMessages, 'en', 'failed', { names })));
  });

  it('keeps every refusal of a long list in the copied report', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const failed = Array.from({ length: 40 }, (_, index) => ({
      packageId: `mod:pub.refused_${index}` as const, displayName: `Refused ${index}`, reason: 'package-unavailable' as const,
    }));
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: async () => completion({ failed }) });
    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await act(async () => {
      fireEvent.click(await within(toast).findByRole('button', { name: diagnosticsMessages.en.copyDiagnostics, hidden: true }));
    });
    const copied = writeText.mock.calls[0]![0];
    for (const { packageId } of failed) expect(copied).toContain(packageId);
  });

  describe('over unsaved work', () => {
    it('reads the character only once the player agrees to discard it', async () => {
      const migratePackages = partly();
      publishWorkshopMigrationHandoff(handoff);
      renderConsumer({ migratePackages }, { undoDepth: 2 });
      const dialog = await screen.findByRole('dialog', { name: translate(replaceMessages, 'en', 'title') });
      expect(migratePackages).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: translate(replaceMessages, 'en', 'confirmTavern') }));
      });
      expect(migratePackages).toHaveBeenCalledExactlyOnceWith(handoff);
    });

    it('drops the migration when the player keeps the preview, and takes the next one', async () => {
      const migratePackages = partly();
      publishWorkshopMigrationHandoff(handoff);
      renderConsumer({ migratePackages }, { undoDepth: 2 });
      const keep = { name: translate(replaceMessages, 'en', 'keep') };
      await act(async () => { fireEvent.click(await screen.findByRole('button', keep)); });
      expect(migratePackages).not.toHaveBeenCalled();
      expect(hasWorkshopMigrationHandoff()).toBe(false);
      act(() => publishWorkshopMigrationHandoff(second));
      expect(await screen.findByRole('button', keep)).toBeVisible();
    });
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
      ...completion({ added: ['One'], failed: [failedTwo], dependencyConflict: true }),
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
