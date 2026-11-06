/** @vitest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  hasWorkshopMigrationHandoff,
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

describe('Workshop migration handoff consumer', () => {
  it('takes a handoff once and reports what it added', async () => {
    const migratePackages = vi.fn<WorkshopPreviewMigration['migratePackages']>(async () => ({
      status: 'completed',
      added: ['One'],
      failed: ['Two'],
    }));
    publishWorkshopMigrationHandoff(handoff);
    const view = renderConsumer({ migratePackages });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent('Some extensions from Bob could not be added'));
    expect(toast).toHaveTextContent(/1 of 2 extensions are ready in the preview\. Not added: Two\./);
    expect(migratePackages).toHaveBeenCalledExactlyOnceWith(handoff);
    expect(hasWorkshopMigrationHandoff()).toBe(false);

    view.rerender(
      <ToastProvider>
        <WorkshopPreviewMigrationContext.Provider value={{ migratePackages }}>
          <p>remounted</p>
        </WorkshopPreviewMigrationContext.Provider>
      </ToastProvider>,
    );
    expect(migratePackages).toHaveBeenCalledOnce();
  });

  it('explains a blocked migration', async () => {
    publishWorkshopMigrationHandoff(handoff);
    renderConsumer({ migratePackages: async () => ({ status: 'blocked', reason: 'session-changed' }) });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent('Extensions were not copied'));
    expect(toast).toHaveTextContent(/character or session changed/);
  });
});
