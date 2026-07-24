/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopTavernBridgeActionError,
  type WorkshopTavernBridgeClient,
} from '@/modules/local-preview/client';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { WorkshopTavernSnapshotPicker } from './WorkshopTavernSnapshotPicker';

const testState = vi.hoisted(() => ({
  bridge: null as WorkshopTavernBridgeClient | null,
}));

vi.mock('@/modules/local-preview/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/local-preview/client')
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
  };
}

function createPreview(
  importTavernSnapshot: WorkshopPreviewContextValue[
    'actions'
  ]['importTavernSnapshot'] = vi.fn(async () => true),
): WorkshopPreviewContextValue {
  return {
    revision: 1,
    state: {
      card: null,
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

describe('WorkshopTavernSnapshotPicker', () => {
  beforeEach(() => {
    testState.bridge = null;
  });

  it('catches controller failures and renders safe stage and field details', async () => {
    const unhandled = vi.fn();
    window.addEventListener('unhandledrejection', unhandled);
    testState.bridge = createBridge(() => Promise.reject(
      new WorkshopTavernBridgeActionError(
        'host-incompatible',
        false,
        {
          stage: 'content-projection',
          field: 'worldbook-entry.strategy.keys-secondary.logic',
        },
      ),
    ));

    render(<WorkshopTavernSnapshotPicker preview={createPreview()} />);
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('当前角色内容投影');
    expect(alert).toHaveTextContent('世界书副关键词逻辑');
    expect(screen.getByRole('button', { name: '读取当前角色' }))
      .toBeEnabled();
    expect(unhandled).not.toHaveBeenCalled();
    window.removeEventListener('unhandledrejection', unhandled);
  });

  it('does not expose unknown downstream error messages', async () => {
    const importSnapshot = vi.fn(async () => {
      throw new Error('secret正文 from Worker');
    });
    testState.bridge = createBridge(async () => ({
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: null,
      worldbookEntries: [],
      regexes: [],
      diagnostics: [],
    }));

    render(
      <WorkshopTavernSnapshotPicker
        preview={createPreview(importSnapshot)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '读取当前角色' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('操作未完成');
    });
    expect(screen.getByRole('alert')).not.toHaveTextContent('secret正文');
  });
});
