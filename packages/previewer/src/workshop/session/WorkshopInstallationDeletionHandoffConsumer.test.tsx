/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  publishWorkshopInstallationDeletionHandoff,
  takeWorkshopInstallationDeletionHandoff,
} from '@daoyuan/previewer/workshop/client/installation-deletion-handoff';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { ToastProvider } from '@daoyuan/ui/toast';

import {
  WorkshopPreviewInstallationDeletionContext,
  type WorkshopPreviewInstallationDeletion,
} from './WorkshopPreviewContexts';
import {
  WorkshopInstallationDeletionHandoffConsumer,
  workshopInstallationDeletionHandoffMessages,
} from './WorkshopInstallationDeletionHandoffConsumer';

const t = (key: keyof typeof workshopInstallationDeletionHandoffMessages.en, parameters?: MessageParameters) => (
  translate(workshopInstallationDeletionHandoffMessages, 'en', key, parameters)
);

const handoff = { worldbookName: 'Workshop · Alice', bridgeReleaseId: 'release-1', bridgeGeneration: 1 };
const name = handoff.worldbookName;

function renderConsumer(deletion: WorkshopPreviewInstallationDeletion) {
  const preview = createPreviewContextFixture({}, {
    tavern: {
      bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
      operation: { status: 'idle' },
      snapshotAvailable: false,
    },
  });
  return render(
    <ToastProvider>
      <WorkshopPreviewInstallationDeletionContext.Provider value={deletion}>
        <WorkshopInstallationDeletionHandoffConsumer preview={preview} />
      </WorkshopPreviewInstallationDeletionContext.Provider>
    </ToastProvider>,
    { reactStrictMode: true },
  );
}

afterEach(() => { takeWorkshopInstallationDeletionHandoff(); });

describe('Workshop installation deletion handoff consumer', () => {
  // A deletion that leaves extensions in the preview warns: its save keeps the worldbook.
  it.each([
    ['every extension left the preview', 0, 'dialog', t('ready', { name }), t('readyDescription')],
    ['extensions remain in the preview', 2, 'alertdialog', t('partly', { name }), t('partlyDescription', { remaining: 2 })],
  ] as const)('reports what a deletion left when %s', async (_case, remaining, role, title, description) => {
    publishWorkshopInstallationDeletionHandoff(handoff);
    renderConsumer({ deleteInstallation: async () => ({ status: 'completed', removed: 3, remaining }) });

    const toast = await screen.findByRole(role, { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent(title));
    expect(toast).toHaveTextContent(description);
  });

  it('takes a deletion once, so a remount never repeats it', async () => {
    const deleteInstallation = vi.fn<WorkshopPreviewInstallationDeletion['deleteInstallation']>(
      async () => ({ status: 'completed', removed: 1, remaining: 0 }),
    );
    publishWorkshopInstallationDeletionHandoff(handoff);
    const view = renderConsumer({ deleteInstallation });
    await screen.findByRole('dialog', { name: t('ready', { name }), hidden: true });
    view.unmount();

    renderConsumer({ deleteInstallation });

    expect(deleteInstallation).toHaveBeenCalledExactlyOnceWith(handoff);
  });

  it('explains a blocked deletion instead of reporting removals', async () => {
    publishWorkshopInstallationDeletionHandoff(handoff);
    renderConsumer({ deleteInstallation: async () => ({ status: 'blocked', reason: 'session-changed' }) });

    const toast = await screen.findByRole('alertdialog', { hidden: true });
    await waitFor(() => expect(toast).toHaveTextContent(t('blocked')));
    expect(toast).toHaveTextContent(t('blocked.session-changed'));
  });
});
