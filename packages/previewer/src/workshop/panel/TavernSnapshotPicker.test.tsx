/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';

import { TavernSnapshotPicker } from './TavernSnapshotPicker';

import { ToastProvider } from '@daoyuan/ui/toast';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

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
    <TavernSnapshotPicker preview={preview}>
      {({ action, details, mobileAction, previewAction }) => (
        <>
          <div aria-label="桌面操作">{action}{previewAction}</div>
          <div aria-label="移动操作">{mobileAction}</div>
          <div aria-label="Preview status">{details}</div>
        </>
      )}
    </TavernSnapshotPicker>,
  );
}

describe('TavernSnapshotPicker', () => {
  it('delegates bridge activation to the Provider lifecycle', async () => {
    const preview = createPreview();
    renderWithNotices(
      <StrictMode>
        <TavernSnapshotPicker preview={preview}>
          {({ action }) => action}
        </TavernSnapshotPicker>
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
        <TavernSnapshotPicker preview={starting}>
          {({ action }) => action}
        </TavernSnapshotPicker>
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
        <TavernSnapshotPicker preview={checking}>
          {({ action }) => action}
        </TavernSnapshotPicker>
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
        <TavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </TavernSnapshotPicker>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1);
    });
    view.rerender(
      <StrictMode>
        <TavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </TavernSnapshotPicker>
      </StrictMode>,
    );
    expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1);

    view.unmount();
    renderWithNotices(
      <StrictMode>
        <TavernSnapshotPicker preview={settled}>
          {({ action }) => action}
        </TavernSnapshotPicker>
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
      <TavernSnapshotPicker preview={ready}>
        {({ action }) => action}
      </TavernSnapshotPicker>,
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
      { name: "Read character" },
    ));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();

    view.rerender(
      <TavernSnapshotPicker preview={createPreview({
        operation: { status: 'capturing' },
      })}>
        {({ action }) => action}
      </TavernSnapshotPicker>,
    );
    expect(screen.getByRole('button', { name: "Reading…" })).toBeDisabled();
  });

  it('keeps the dock’s place while connecting or after the session expired, with busy labels ending in …', () => {
    const view = renderPicker(createPreview({ bridge: { status: 'connecting' } }));
    const dock = () => screen.getByLabelText('移动操作');
    expect(within(dock()).getByRole('button', { name: 'Connecting…' })).toBeDisabled();
    view.unmount();

    renderPicker(createPreview({ bridge: { status: 'invalidated', reason: 'closed', dismissible: true } }));
    expect(within(dock()).getByRole('button', { name: 'Session expired' })).toBeDisabled();
    cleanup();

    renderPicker(createPreview({ operation: { status: 'capturing' } }));
    expect(within(dock()).getByRole('button', { name: 'Reading…' })).toHaveAttribute('aria-busy', 'true');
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
      { name: "Read character" },
    )).toBeDisabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not offer apply without an imported Tavern baseline', () => {
    renderPicker(createPreview({ hasCard: true, applicable: true }));
    expect(screen.queryByRole('button', { name: "Save" }))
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
      { name: "Save" },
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
      name: "Confirm save",
    })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
    first.unmount();

    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: "Confirm save",
    })).toBeEnabled();
    expect(screen.getByRole('dialog'))
      .toHaveTextContent("2 adjustments, 2 entries");
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText("Close"));
    expect(screen.queryByRole('dialog'))
      .not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: "Confirm save",
    })).toBeEnabled();
    expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it.each([
    ['mutating', 'Saving; keep SillyTavern open'],
    ['verifying', 'Verifying'],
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
        name: "Saving",
      })).toBeDisabled();
      expect(screen.queryByRole('button', { name: "Cancel" }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('dialog'))
        .toHaveTextContent(statusText);
      fireEvent.click(within(screen.getByRole('dialog')).getByLabelText("Close"));
      view.rerender(
        <TavernSnapshotPicker preview={preview}>
          {({ previewAction }) => previewAction}
        </TavernSnapshotPicker>,
      );
      expect(screen.queryByRole('dialog'))
        .not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: "Saving" }))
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
      name: "Cancel",
    })).toBeEnabled();

    fireEvent.click(desktopCancel);
    expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });

  it('keeps dismissed save progress quiet across phases while still showing a failure', () => {
    const operation = {
      status: 'applying',
      preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) },
      state: { state: 'mutating' },
    } as const;
    const preview = createPreview({ operation });
    const picker = (value: WorkshopPreviewContextValue) => (
      <TavernSnapshotPicker preview={value}>{({ previewAction }) => previewAction}</TavernSnapshotPicker>
    );
    const view = renderWithNotices(picker(preview));
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText('Close'));
    view.rerender(picker({ ...preview, tavern: { ...preview.tavern, operation: {
      ...operation,
      state: { state: 'verifying' },
    } } }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender(picker({ ...preview, tavern: { ...preview.tavern, operation: {
      status: 'failed', action: 'apply', message: { kind: 'text', key: 'checkIncomplete' },
    } } }));
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent('Checks incomplete');
  });

  it('projects Provider-owned Tavern failures and leaves capture retryable', () => {
    const preview = createPreview({
      operation: {
        status: 'failed',
        action: 'capture',
        message: { kind: 'text', key: 'checkEngineFailed' },
      },
    });
    renderPicker(preview);

    expect(screen.getByRole('alert')).toHaveTextContent(/Checks failed/i);
    expect(screen.getByLabelText("Preview status")).toBeEmptyDOMElement();
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: "Read character" },
    )).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows a new failure after dismissing an earlier failure with the same message', () => {
    const failed = createPreview({ operation: {
      status: 'failed', action: 'prepare', message: { kind: 'text', key: 'checkIncomplete' },
    } });
    const renderFeedback = (preview: WorkshopPreviewContextValue) => (
      <TavernSnapshotPicker preview={preview}>
        {({ previewAction }) => previewAction}
      </TavernSnapshotPicker>
    );
    const view = renderWithNotices(renderFeedback(failed));
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { status: 'preparing' } },
    }));
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { ...failed.tavern.operation } },
    }));
    expect(screen.getByRole('alert')).toHaveTextContent("Checks incomplete");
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
      { name: "Save" },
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
      <TavernSnapshotPicker preview={prepared}>
        {({ previewAction }) => previewAction}
      </TavernSnapshotPicker>,
    );
    fireEvent.click(screen.getByRole('button', {
      name: "Confirm save",
    }));
    expect(prepared.actions.applyTavernPrepared)
      .toHaveBeenCalledWith('preview_0123456789');
    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
    expect(prepared.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });
});
