/** @vitest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  publishWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { ToastProvider } from '@daoyuan/ui/toast';

import { WorkshopPreviewMigrationContext, type WorkshopPreviewMigration } from './WorkshopPreviewContexts';
import { WorkshopMigrationHandoffConsumer } from './WorkshopMigrationHandoffConsumer';

const READY_BRIDGE = { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true } as const;

function renderConsumer(migration: WorkshopPreviewMigration) {
  const preview = createPreviewContextFixture({
    analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
  }, {
    tavern: { bridge: READY_BRIDGE, operation: { status: 'idle' }, snapshotAvailable: false },
  });
  return render(
    <ToastProvider>
      <WorkshopPreviewMigrationContext.Provider value={migration}>
        <WorkshopMigrationHandoffConsumer preview={preview} />
      </WorkshopPreviewMigrationContext.Provider>
    </ToastProvider>,
  );
}

const handoff = {
  sourceLabel: 'Bob',
  packages: [{ packageId: 'mod:pub.one', displayName: 'One' }, { packageId: 'mod:pub.two', displayName: 'Two' }],
  bridgeReleaseId: 'release-1',
  bridgeGeneration: 1,
};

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
});
