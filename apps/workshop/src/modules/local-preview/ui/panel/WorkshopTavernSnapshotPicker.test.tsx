/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopTavernBridgeActionError,
  type WorkshopTavernBridgeClient,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  WorkshopTavernSessionTerminatedError,
} from '@/modules/local-preview/client/workshop-preview-errors';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { WorkshopTavernSnapshotPicker } from './WorkshopTavernSnapshotPicker';

const testState = vi.hoisted(() => ({
  bridge: null as WorkshopTavernBridgeClient | null,
}));

vi.mock('@/modules/local-preview/client/tavern-bridge', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/local-preview/client/tavern-bridge')
  >();
  return {
    ...actual,
    getBrowserWorkshopTavernBridgeClient: () => {
      if (testState.bridge === null) throw new Error('Missing bridge fixture');
      return testState.bridge;
    },
  };
});

function createBridge(
  captureSnapshot: WorkshopTavernBridgeClient['captureSnapshot'],
): WorkshopTavernBridgeClient {
  const ready = {
    status: 'ready',
    releaseId: 'release-1',
    generation: 1,
    dismissible: true,
  } as const;
  return {
    connect: () => () => undefined,
    getSnapshot: () => ready,
    getServerSnapshot: () => ready,
    subscribe: () => () => undefined,
    captureSnapshot,
    prepareApply: vi.fn(),
    applyPrepared: vi.fn(),
    cancelPrepared: vi.fn(),
    dismissModal: vi.fn(),
  };
}

function createPreview(
  importTavernSnapshot: WorkshopPreviewContextValue[
    'actions'
  ]['importTavernSnapshot'] = vi.fn(async () => true),
  hasCard = false,
): WorkshopPreviewContextValue {
  return {
    revision: 1,
    tavernSnapshotAvailable: hasCard,
    state: {
      card: hasCard ? {} : null,
      readOnly: false,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'pending-card-context',
      },
    },
    actions: {
      importTavernSnapshot,
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
  } as unknown as WorkshopPreviewContextValue;
}

function createApplicablePreview(): WorkshopPreviewContextValue {
  const preview = createPreview(undefined, true);
  return {
    ...preview,
    state: {
      ...preview.state,
      analysis: {
        status: 'verdict',
        verdict: 'valid-with-warnings',
        reason: null,
      },
      projection: {
        ...preview.state.projection,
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
  } as WorkshopPreviewContextValue;
}

function renderPicker(preview: WorkshopPreviewContextValue) {
  return render(
    <WorkshopTavernSnapshotPicker preview={preview}>
      {({ action, details }) => (
        <>
          <div>{action}</div>
          <div>{details}</div>
        </>
      )}
    </WorkshopTavernSnapshotPicker>,
  );
}

describe('WorkshopTavernSnapshotPicker', () => {
  beforeEach(() => {
    testState.bridge = null;
  });

  it('owns the Tavern connection only while the picker is mounted', async () => {
    const disconnect = vi.fn();
    const connect = vi.fn(() => disconnect);
    testState.bridge = {
      ...createBridge(vi.fn()),
      connect,
    };

    const view = render(
      <StrictMode>
        <WorkshopTavernSnapshotPicker preview={createPreview()}>
          {({ action, details }) => (
            <>
              <div>{action}</div>
              <div>{details}</div>
            </>
          )}
        </WorkshopTavernSnapshotPicker>
      </StrictMode>,
    );

    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    expect(disconnect).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('catches controller failures and renders safe stage and field details', async () => {
    const unhandled = vi.fn();
    const controllerError = new WorkshopTavernBridgeActionError(
      'host-incompatible',
      false,
      {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
    );
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    window.addEventListener('unhandledrejection', unhandled);
    testState.bridge = createBridge(() => Promise.reject(
      controllerError,
    ));

    renderPicker(createPreview());
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('当前角色内容投影');
    expect(alert).toHaveTextContent('当前角色 Regex 替换文本');
    expect(alert).toHaveTextContent('1 MiB');
    expect(screen.getByRole('button', { name: '读取当前角色' }))
      .toBeEnabled();
    expect(unhandled).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('capture'),
      controllerError,
    );
    window.removeEventListener('unhandledrejection', unhandled);
  });

  it('does not expose unknown downstream error messages', async () => {
    const workerError = new Error('secret正文 from Worker');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const importSnapshot = vi.fn(async () => {
      throw workerError;
    });
    testState.bridge = createBridge(async () => ({
      snapshotId: 'snapshot_0123456789',
      snapshotBytes: new Uint8Array([1]),
    }));

    renderPicker(createPreview(importSnapshot));
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('操作未完成');
    });
    expect(screen.getByRole('alert')).not.toHaveTextContent('secret正文');
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('capture'),
      workerError,
    );
  });

  it('keeps capture retryable when the Worker rejects the captured snapshot', async () => {
    const importSnapshot = vi.fn(async () => false);
    testState.bridge = createBridge(async () => ({
      snapshotId: 'snapshot_0123456789',
      snapshotBytes: new Uint8Array([1]),
    }));

    renderPicker(createPreview(importSnapshot));
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('未能完成检查');
    expect(screen.getByRole('button', { name: '读取当前角色' })).toBeEnabled();
  });

  it('relabels the capture action after loading', () => {
    testState.bridge = createBridge(vi.fn());
    const view = renderPicker(createPreview());

    expect(screen.getByRole('button', { name: '读取当前角色' }))
      .toBeInTheDocument();

    view.rerender(
      <WorkshopTavernSnapshotPicker preview={createPreview(undefined, true)}>
        {({ action, details }) => (
          <>
            <div>{action}</div>
            <div>{details}</div>
          </>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    expect(screen.getByRole('button', { name: '重新读取' }))
      .toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tavern 当前角色' }))
      .not.toBeInTheDocument();
  });

  it('does not offer apply without an imported Tavern baseline', () => {
    testState.bridge = createBridge(vi.fn());
    const preview = {
      ...createApplicablePreview(),
      tavernSnapshotAvailable: false,
    };

    render(
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ action, previewAction }) => (
          <div>
            {action}
            {previewAction}
          </div>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    expect(screen.getByRole('button', { name: '重新读取' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '应用到 Tavern' }))
      .not.toBeInTheDocument();
  });

  it('allows warning-only previews through prepare and apply states', async () => {
    testState.bridge = createBridge(vi.fn());
    const preview = createApplicablePreview();
    const preparedApply = {
      snapshotId: 'snapshot_0123456789',
      previewId: 'preview_0123456789',
      planHash: 'a'.repeat(64),
    };
    let resolvePrepare!: (prepared: typeof preparedApply) => void;
    vi.spyOn(preview.actions, 'prepareTavernApply')
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolvePrepare = resolve;
      }))
      .mockResolvedValue(preparedApply);
    let resolveApply!: (applied: boolean) => void;
    vi.spyOn(preview.actions, 'applyTavernPrepared').mockImplementation(
      (_previewId, onState) => {
        if (!onState) throw new Error('Expected apply state observer');
        onState({ state: 'verifying', dismissible: false });
        return new Promise((resolve) => {
          resolveApply = resolve;
        });
      },
    );

    render(
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ action, details, previewAction }) => (
          <>
            <div aria-label="预览页头操作">
              {action}
              {previewAction}
            </div>
            <div aria-label="预览状态">{details}</div>
          </>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    const headerActions = screen.getByLabelText('预览页头操作');
    expect(within(headerActions).getByRole('button', { name: '重新读取' }))
      .toBeEnabled();
    expect(within(headerActions).getByRole('button', { name: '应用到 SillyTavern' }))
      .toBeEnabled();
    expect(screen.queryByRole('region', { name: 'SillyTavern 应用状态' }))
      .not.toBeInTheDocument();

    fireEvent.click(within(headerActions).getByRole('button', {
      name: '应用到 SillyTavern',
    }));
    expect(within(headerActions).getByRole('button', { name: '验证中' }))
      .toBeDisabled();
    await act(async () => resolvePrepare(preparedApply));

    await waitFor(() => {
      expect(within(headerActions).getByRole('button', { name: '取消' }))
        .toBeEnabled();
      expect(within(headerActions).getByRole('button', {
        name: '确认应用到 SillyTavern',
      }))
        .toBeEnabled();
    });
    expect(screen.getByRole('region', { name: 'SillyTavern 应用状态' }))
      .toHaveTextContent('共 2 项调整，其中 2 个条目发生变化');

    fireEvent.click(within(headerActions).getByRole('button', {
      name: '确认应用到 SillyTavern',
    }));
    expect(within(headerActions).getByRole('button', {
      name: '正在应用到 SillyTavern',
    }))
      .toBeDisabled();
    await act(async () => resolveApply(true));
    await waitFor(() => {
      expect(within(headerActions).getByRole('button', {
        name: '应用到 SillyTavern',
      })).toBeEnabled();
    });

    fireEvent.click(within(headerActions).getByRole('button', {
      name: '应用到 SillyTavern',
    }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'SillyTavern 应用状态' }))
        .toHaveTextContent('共 2 项调整，其中 2 个条目发生变化');
    });
    expect(screen.getByRole('region', { name: 'SillyTavern 应用状态' }))
      .not.toHaveTextContent(/核对.*写入结果/);
  });

  it('presents a prepare ownership failure as a Tavern action error', async () => {
    testState.bridge = createBridge(vi.fn());
    const preview = createApplicablePreview();
    const prepareError = new WorkshopTavernBridgeActionError(
      'ownership-ambiguous',
      false,
      { stage: 'action-input', field: 'plan' },
    );
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(preview.actions, 'prepareTavernApply').mockRejectedValue(
      prepareError,
    );

    render(
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ previewAction, details }) => (
          <>
            <div>{previewAction}</div>
            <div>{details}</div>
          </>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: '应用到 SillyTavern',
    }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('无法唯一确认');
    expect(alert).not.toHaveTextContent('自动检查引擎');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('presents partial apply diagnostics once and retires the consumed preparation', async () => {
    testState.bridge = createBridge(vi.fn());
    const preview = createApplicablePreview();
    const preparedApply = {
      snapshotId: 'snapshot_0123456789',
      previewId: 'preview_0123456789',
      planHash: 'a'.repeat(64),
    };
    const applyError = new WorkshopTavernBridgeActionError(
      'partial-apply',
      true,
      { stage: 'apply-write', field: 'worldbook-bindings' },
    );
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(preview.actions, 'prepareTavernApply').mockResolvedValue(preparedApply);
    vi.spyOn(preview.actions, 'applyTavernPrepared').mockImplementation(
      async (_previewId, onState) => {
        onState?.({ state: 'mutating', dismissible: false });
        throw applyError;
      },
    );

    render(
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ details, previewAction }) => (
          <>
            <div>{previewAction}</div>
            <div>{details}</div>
          </>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    fireEvent.click(screen.getByRole('button', { name: '应用到 SillyTavern' }));
    fireEvent.click(await screen.findByRole('button', {
      name: '确认应用到 SillyTavern',
    }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('写入中途失败');
    expect(alert).toHaveTextContent('角色世界书绑定');
    expect(alert).not.toHaveTextContent('自动检查引擎');
    expect(screen.queryByRole('region', { name: 'SillyTavern 应用状态' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '确认应用到 SillyTavern' }))
      .not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('retires a prepared apply before reading a new Tavern baseline', async () => {
    const captureSnapshot = vi.fn(() => new Promise<never>(() => undefined));
    testState.bridge = createBridge(captureSnapshot);
    const preview = createApplicablePreview();
    vi.spyOn(preview.actions, 'prepareTavernApply').mockResolvedValue({
      snapshotId: 'snapshot_0123456789',
      previewId: 'preview_0123456789',
      planHash: 'a'.repeat(64),
    });

    render(
      <WorkshopTavernSnapshotPicker preview={preview}>
        {({ action, previewAction }) => (
          <>
            <div>{action}</div>
            <div>{previewAction}</div>
          </>
        )}
      </WorkshopTavernSnapshotPicker>,
    );

    fireEvent.click(screen.getByRole('button', { name: '应用到 SillyTavern' }));
    expect(await screen.findByRole('button', {
      name: '确认应用到 SillyTavern',
    })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }));

    expect(screen.queryByRole('button', { name: '确认应用到 SillyTavern' }))
      .not.toBeInTheDocument();
    await waitFor(() => {
      expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
      expect(captureSnapshot).toHaveBeenCalledOnce();
    });
  });

  it.each([
    'cancelled',
    'session-invalid',
    'stale',
  ] as const)('keeps expected %s outcomes out of Console', async (code) => {
    const expectedOutcome = new WorkshopTavernBridgeActionError(code, false);
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    testState.bridge = createBridge(() => Promise.reject(expectedOutcome));

    renderPicker(createPreview());
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('keeps an already-reported connection termination out of Console', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    testState.bridge = createBridge(() => Promise.reject(
      new WorkshopTavernSessionTerminatedError(),
    ));

    renderPicker(createPreview());
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('会话已结束');
    expect(consoleError).not.toHaveBeenCalled();
  });
});
