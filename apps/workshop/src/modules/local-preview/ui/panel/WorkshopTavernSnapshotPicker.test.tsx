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
import { createEmptyLocalPreviewProjectionV3 } from '@/modules/local-preview/ui/view-model';

import { WorkshopTavernSnapshotPicker } from './WorkshopTavernSnapshotPicker';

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
  operation?: WorkshopPreviewTavernOperation;
  snapshotAvailable?: boolean;
  hasCard?: boolean;
  applicable?: boolean;
  removalOnly?: boolean;
}> = {}): WorkshopPreviewContextValue {
  const hasCard = input.hasCard ?? input.snapshotAvailable ?? false;
  return {
    revision: 1,
    registry: { status: 'idle', source: null, error: null },
    actionError: null,
    tavern: {
      bridge: READY_BRIDGE,
      operation: input.operation ?? IDLE_OPERATION,
      snapshotAvailable: input.snapshotAvailable ?? false,
    },
    state: {
      card: hasCard ? {} : null,
      readOnly: false,
      analysis: input.applicable
        ? { status: 'verdict', verdict: 'valid-with-warnings', reason: null }
        : {
            status: 'no-verdict',
            verdict: null,
            reason: 'pending-card-context',
          },
      projection: {
        ...createEmptyLocalPreviewProjectionV3(),
        capabilities: {
          repair: false,
          tavernApply: input.removalOnly
            ? {
                mode: 'package-removal',
                removePackageIds: ['mod:publisher.example'],
              }
            : input.applicable
              ? { mode: 'resolved-target' }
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
  return render(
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
    render(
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

  it('projects capture state and delegates the capture transaction', () => {
    const preview = createPreview();
    const view = renderPicker(preview);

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
    renderPicker(createPreview({ hasCard: true, snapshotAvailable: true }));
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: '重新读取' },
    )).toBeEnabled();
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
    first.unmount();

    renderPicker(preview);
    expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
      name: '确认应用到 SillyTavern',
    })).toBeEnabled();
    expect(screen.getByRole('region', { name: 'SillyTavern 应用状态' }))
      .toHaveTextContent('共 2 项调整');
  });

  it.each([
    ['mutating', '正在写入'],
    ['verifying', '正在核对'],
  ] as const)(
    'projects non-dismissible %s progress without local state mirroring',
    (state, statusText) => {
      renderPicker(createPreview({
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
      }));

      expect(within(screen.getByLabelText('桌面操作')).getByRole('button', {
        name: '正在应用到 SillyTavern',
      })).toBeDisabled();
      expect(screen.queryByRole('button', { name: '取消' }))
        .not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'SillyTavern 应用状态' }))
        .toHaveTextContent(statusText);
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
    renderPicker(createPreview({
      operation: {
        status: 'failed',
        action: 'capture',
        message: '读取当前角色失败：操作未完成，请重试。',
      },
    }));

    expect(screen.getByRole('alert')).toHaveTextContent('操作未完成');
    expect(within(screen.getByLabelText('桌面操作')).getByRole(
      'button',
      { name: '读取当前角色' },
    )).toBeEnabled();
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
