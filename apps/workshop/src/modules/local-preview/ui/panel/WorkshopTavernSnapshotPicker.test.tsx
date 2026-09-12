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
  return {
    revision: 1,
    registry: { status: 'idle', source: null, error: null },
    actionError: null,
    tavern: {
      bridge: input.bridge ?? READY_BRIDGE,
      operation: input.operation ?? IDLE_OPERATION,
      snapshotAvailable: input.snapshotAvailable ?? false,
    },
    state: {
      card: hasCard ? {} : null,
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
            accessibleText: '共 2 项调整，其中 2 个条目发生变化',
          },
        },
      },
    },
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      captureTavernSnapshot: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
  } as unknown as WorkshopPreviewContextValue;
}

function renderPicker(preview: WorkshopPreviewContextValue) {
  return renderWithNotices(
    <WorkshopTavernSnapshotPicker preview={preview}>
      {({ action, details, mobileAction, previewAction }) => (
        <>
          <div aria-label="桌面操作">{action}{previewAction}</div>
          <div aria-label="移动操作">{mobileAction}</div>
          <div aria-label="预览状态">{details}</div>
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
      { name: '读取当前角色' },
    ));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();

    view.rerender(
      <WorkshopTavernSnapshotPicker preview={createPreview({
        operation: { status: 'capturing' },
      })}>
        {({ action }) => action}
      </WorkshopTavernSnapshotPicker>,
    );
    expect(screen.getByRole('button', { name: '读取中' })).toBeDisabled();
  });

  it('relabels capture after a Tavern baseline is available', () => {
    const preview = createPreview({ hasCard: true, snapshotAvailable: true });
    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: '重新读取' },
    )).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not replace a read-only preview with an automatic capture', () => {
    const preview = createPreview({ readOnly: true });
    renderPicker(preview);

    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: '读取当前角色' },
    )).toBeDisabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not offer apply without an imported Tavern baseline', () => {
    renderPicker(createPreview({ hasCard: true, applicable: true }));
    expect(screen.queryByRole('button', { name: '应用到 SillyTavern' }))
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
      { name: '应用到 SillyTavern' },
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
      name: '确认应用到 SillyTavern',
    })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
    first.unmount();

    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: '确认应用到 SillyTavern',
    })).toBeEnabled();
    expect(screen.getByRole('status', { name: 'SillyTavern 应用状态' }))
      .toHaveTextContent('共 2 项调整');
    fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
    expect(screen.queryByRole('status', { name: 'SillyTavern 应用状态' }))
      .not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: '确认应用到 SillyTavern',
    })).toBeEnabled();
    expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it.each([
    ['mutating', '正在写入'],
    ['verifying', '正在核对'],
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
        name: '正在应用到 SillyTavern',
      })).toBeDisabled();
      expect(screen.queryByRole('button', { name: '取消' }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'SillyTavern 应用状态' }))
        .toHaveTextContent(statusText);
      fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
      view.rerender(
        <WorkshopTavernSnapshotPicker preview={preview}>
          {({ previewAction }) => previewAction}
        </WorkshopTavernSnapshotPicker>,
      );
      expect(screen.queryByRole('status', { name: 'SillyTavern 应用状态' }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '正在应用到 SillyTavern' }))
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
      { name: '取消' },
    );
    expect(desktopCancel).toBeEnabled();
    expect(within(screen.getByLabelText('移动操作')).getByRole('button', {
      name: '取消应用',
    })).toBeEnabled();

    fireEvent.click(desktopCancel);
    expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });

  it('projects Provider-owned Tavern failures and leaves capture retryable', () => {
    const preview = createPreview({
      operation: {
        status: 'failed',
        action: 'capture',
        message: '读取当前角色失败：操作未完成，请重试。',
      },
    });
    renderPicker(preview);

    expect(screen.getByRole('alert')).toHaveTextContent('操作未完成');
    expect(screen.getByLabelText('预览状态')).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: '读取当前角色' },
    )).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows a new failure after dismissing an earlier failure with the same message', () => {
    const failed = createPreview({ operation: {
      status: 'failed', action: 'prepare', message: '验证未完成，请重试。',
    } });
    const renderFeedback = (preview: WorkshopPreviewContextValue) => (
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ previewAction }) => previewAction}
      </WorkshopTavernSnapshotPicker>
    );
    const view = renderWithNotices(renderFeedback(failed));
    fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { status: 'preparing' } },
    }));
    view.rerender(renderFeedback({
      ...failed,
      tavern: { ...failed.tavern, operation: { ...failed.tavern.operation } },
    }));
    expect(screen.getByRole('alert')).toHaveTextContent('验证未完成');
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
      { name: '应用到 SillyTavern' },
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
      name: '确认应用到 SillyTavern',
    }));
    expect(prepared.actions.applyTavernPrepared)
      .toHaveBeenCalledWith('preview_0123456789');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(prepared.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });
});
