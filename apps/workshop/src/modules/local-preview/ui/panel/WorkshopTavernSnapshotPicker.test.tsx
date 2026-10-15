/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import { createPreviewContextFixture } from '#test/local-preview-context';

import { WorkshopTavernSnapshotPicker } from './WorkshopTavernSnapshotPicker';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const READY_BRIDGE = Object.freeze({
  status: 'ready' as const,
  releaseId: 'release-1',
  generation: 1,
  dismissible: true,
});
const IDLE_OPERATION = Object.freeze({ status: 'idle' as const });
type WorkshopPreviewTavernOperation = WorkshopPreviewContextValue[
  'tavern'
]['operation'];

function createPreview(input: Readonly<{
  analysis?: WorkshopPreviewContextValue['state']['analysis'];
  bridge?: WorkshopPreviewContextValue['tavern']['bridge'];
  operation?: WorkshopPreviewTavernOperation;
  snapshotAvailable?: boolean;
  hasCard?: boolean;
  applicable?: boolean;
  readOnly?: boolean;
  removalOnly?: boolean;
}> = {}): WorkshopPreviewContextValue {
  const hasCard = input.hasCard ?? input.snapshotAvailable ?? false;
  return createPreviewContextFixture({
    card: hasCard ? { status: 'exact', coreVersion: '5.2.0' } : null,
    readOnly: input.readOnly ?? false,
    analysis: input.analysis ?? (input.applicable
      ? { status: 'verdict', verdict: 'valid-with-warnings', reason: null }
      : {
          status: 'no-verdict',
          verdict: null,
          reason: 'pending-card-context',
        }),
    projection: {
      ...createEmptyLocalPreviewProjectionV1(),
      capabilities: {
        repair: false,
        tavernApply: input.removalOnly
          ? {
              mode: 'package-removal',
              removePackageIds: ['mod:publisher.example'],
            }
          : input.applicable
            ? { mode: 'source-target' }
            : null,
      },
      diff: {
        groups: [],
        summary: {
          hasChanges: true,
          changedNodes: 2,
          changedEntries: 2,
          unchangedNodes: 1,
          accessibleText: "2 adjustments in total, affecting 2 entries",
        },
      },
    },
  }, {
    registry: { status: 'idle', source: null, error: null },
    tavern: {
      bridge: input.bridge ?? READY_BRIDGE,
      operation: input.operation ?? IDLE_OPERATION,
      snapshotAvailable: input.snapshotAvailable ?? false,
    },
  });
}

function renderPicker(preview: WorkshopPreviewContextValue) {
  return renderWithNotices(
    <WorkshopTavernSnapshotPicker preview={preview}>
      {({ action, details, mobileAction, previewAction }) => (
        <>
          <div aria-label="桌面操作">{action}{previewAction}</div>
          <div aria-label="移动操作">{mobileAction}</div>
          <div aria-label="Preview status">{details}</div>
        </>
      )}
    </WorkshopTavernSnapshotPicker>,
  );
}

describe('WorkshopTavernSnapshotPicker', () => {
  it('delegates bridge activation to the Provider lifecycle', async () => {
    const preview = createPreview();
    renderWithNotices(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={preview}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(preview.actions.activateTavernBridge).toHaveBeenCalled();
    });
  });

  it('waits for Preview initialization before capturing once per mount', async () => {
    const starting = createPreview({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'initializing',
      },
    });
    const view = renderWithNotices(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={starting}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(starting.actions.activateTavernBridge).toHaveBeenCalled();
    });
    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    const checking = {
      ...starting,
      state: {
        ...starting.state,
        analysis: {
          status: 'checking' as const,
          verdict: null,
          reason: 'checking' as const,
        },
      },
    } satisfies WorkshopPreviewContextValue;
    view.rerender(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={checking}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );
    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    const settled = {
      ...checking,
      state: {
        ...checking.state,
        analysis: {
          status: 'no-verdict' as const,
          verdict: null,
          reason: 'pending-card-context' as const,
        },
      },
    } satisfies WorkshopPreviewContextValue;
    view.rerender(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1);
    });
    view.rerender(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );
    expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1);

    view.unmount();
    renderWithNotices(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );
    await waitFor(() => {
      expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(2);
    });
  });

  it('waits for Tavern connection after Preview initialization settles', async () => {
    const starting = createPreview({ bridge: { status: 'connecting' } });
    const view = renderPicker(starting);

    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    const ready = {
      ...starting,
      tavern: {
        ...starting.tavern,
        bridge: READY_BRIDGE,
      },
    } satisfies WorkshopPreviewContextValue;
    view.rerender(
      <WorkshopTavernSnapshotPicker preview={ready}>
        {({ action }) => action}
      </WorkshopTavernSnapshotPicker>,
    );

    await waitFor(() => {
      expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    });
  });

  it('projects capture state and delegates the capture transaction', () => {
    const preview = createPreview();
    const view = renderPicker(preview);

    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    vi.mocked(preview.actions.captureTavernSnapshot).mockClear();

    fireEvent.click(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Read current character" },
    ));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();

    view.rerender(
      <WorkshopTavernSnapshotPicker preview={createPreview({
        operation: { status: 'capturing' },
      })}>
        {({ action }) => action}
      </WorkshopTavernSnapshotPicker>,
    );
    expect(screen.getByRole('button', { name: "Reading" })).toBeDisabled();
  });

  it('relabels capture after a Tavern baseline is available', () => {
    const preview = createPreview({ hasCard: true, snapshotAvailable: true });
    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Read again" },
    )).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not replace a read-only preview with an automatic capture', () => {
    const preview = createPreview({ readOnly: true });
    renderPicker(preview);

    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Read current character" },
    )).toBeDisabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not offer apply without an imported Tavern baseline', () => {
    renderPicker(createPreview({ hasCard: true, applicable: true }));
    expect(screen.queryByRole('button', { name: "Apply to SillyTavern" }))
      .not.toBeInTheDocument();
  });

  it('offers apply for a removal-only unsupported Tavern card', () => {
    const preview = createPreview({
      hasCard: true,
      snapshotAvailable: true,
      removalOnly: true,
    });
    renderPicker(preview);

    fireEvent.click(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Apply to SillyTavern" },
    ));
    expect(preview.actions.prepareTavernApply).toHaveBeenCalledOnce();
  });

  it('projects a prepared operation across picker remounts', () => {
    const preview = createPreview({
      applicable: true,
      snapshotAvailable: true,
      operation: {
        status: 'prepared',
        preview: {
          snapshotId: 'snapshot_0123456789',
          previewId: 'preview_0123456789',
          planHash: 'a'.repeat(64),
        },
      },
    });
    const first = renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: "Confirm apply to SillyTavern",
    })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
    first.unmount();

    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: "Confirm apply to SillyTavern",
    })).toBeEnabled();
    expect(screen.getByRole('status', { name: "SillyTavern apply status" }))
      .toHaveTextContent("2 adjustments in total");
    fireEvent.click(screen.getByRole('button', { name: "Dismiss apply notice" }));
    expect(screen.queryByRole('status', { name: "SillyTavern apply status" }))
      .not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: "Confirm apply to SillyTavern",
    })).toBeEnabled();
    expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it.each([
    ['mutating', 'Applying changes'],
    ['verifying', 'Checking applied changes'],
  ] as const)(
    'keeps the %s operation running when its feedback is dismissed',
    (state, statusText) => {
      const preview = createPreview({
        applicable: true,
        snapshotAvailable: true,
        operation: {
          status: 'applying',
          preview: {
            snapshotId: 'snapshot_0123456789',
            previewId: 'preview_0123456789',
            planHash: 'a'.repeat(64),
          },
          state: { state },
        },
      });
      const view = renderPicker(preview);

      expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
        name: "Applying to SillyTavern",
      })).toBeDisabled();
      expect(screen.queryByRole('button', { name: "Cancel" }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: "SillyTavern apply status" }))
        .toHaveTextContent(statusText);
      fireEvent.click(screen.getByRole('button', { name: "Dismiss apply notice" }));
      view.rerender(
        <WorkshopTavernSnapshotPicker preview={preview}>
          {({ previewAction }) => previewAction}
        </WorkshopTavernSnapshotPicker>,
      );
      expect(screen.queryByRole('status', { name: "SillyTavern apply status" }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: "Applying to SillyTavern" }))
        .toBeDisabled();
      expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
    },
  );

  it('allows cancelling an apply before the first persistent write', () => {
    const preview = createPreview({
      applicable: true,
      snapshotAvailable: true,
      operation: {
        status: 'applying',
        preview: {
          snapshotId: 'snapshot_0123456789',
          previewId: 'preview_0123456789',
          planHash: 'a'.repeat(64),
        },
        state: { state: 'preflight' },
      },
    });
    renderPicker(preview);

    const desktopCancel = within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Cancel" },
    );
    expect(desktopCancel).toBeEnabled();
    expect(within(screen.getByLabelText('移动操作')).getByRole('button', {
      name: "Cancel apply",
    })).toBeEnabled();

    fireEvent.click(desktopCancel);
    expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });

  it('projects Provider-owned Tavern failures and leaves capture retryable', () => {
    const preview = createPreview({
      operation: {
        status: 'failed',
        action: 'capture',
        message: "Read current character failed: the operation did not finish. Retry.",
      },
    });
    renderPicker(preview);

    expect(screen.getByRole('alert')).toHaveTextContent(/operation did not finish/i);
    expect(screen.getByLabelText("Preview status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: "Dismiss apply notice" }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Read current character" },
    )).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows a new failure after dismissing an earlier failure with the same message', () => {
    const failed = createPreview({ operation: {
      status: 'failed', action: 'prepare', message: 'Verification incomplete. Retry.',
    } });
    const renderFeedback = (preview: WorkshopPreviewContextValue) => (
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ previewAction }) => previewAction}
      </WorkshopTavernSnapshotPicker>
    );
    const view = renderWithNotices(renderFeedback(failed));
    fireEvent.click(screen.getByRole('button', { name: "Dismiss apply notice" }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { status: 'preparing' } },
    }));
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { ...failed.tavern.operation } },
    }));
    expect(screen.getByRole('alert')).toHaveTextContent("Verification incomplete");
  });

  it('delegates prepare, apply, and cancellation without owning their state', () => {
    const ready = createPreview({
      applicable: true,
      snapshotAvailable: true,
      hasCard: true,
    });
    const view = renderPicker(ready);
    fireEvent.click(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Apply to SillyTavern" },
    ));
    expect(ready.actions.prepareTavernApply).toHaveBeenCalledOnce();

    const prepared = createPreview({
      applicable: true,
      snapshotAvailable: true,
      hasCard: true,
      operation: {
        status: 'prepared',
        preview: {
          snapshotId: 'snapshot_0123456789',
          previewId: 'preview_0123456789',
          planHash: 'a'.repeat(64),
        },
      },
    });
    view.rerender(
      <WorkshopTavernSnapshotPicker preview={prepared}>
        {({ previewAction }) => previewAction}
      </WorkshopTavernSnapshotPicker>,
    );
    fireEvent.click(screen.getByRole('button', {
      name: "Confirm apply to SillyTavern",
    }));
    expect(prepared.actions.applyTavernPrepared)
      .toHaveBeenCalledWith('preview_0123456789');
    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
    expect(prepared.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });
});
