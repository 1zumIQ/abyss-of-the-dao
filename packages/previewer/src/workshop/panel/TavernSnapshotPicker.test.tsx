/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { presentTestPreviewMessage } from '../../../testing/registry-presentation';

import { tavernSnapshotMessages } from './tavern-snapshot-messages';
import { TavernSnapshotPicker } from './TavernSnapshotPicker';

const t = (key: keyof typeof tavernSnapshotMessages.en, parameters?: MessageParameters) => (
  translate(tavernSnapshotMessages, 'en', key, parameters)
);
const busy = (label: string) => t('busy_label', { label });
const close = translate(uiMessages, 'en', 'close');

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const READY_BRIDGE = Object.freeze({
  status: 'ready' as const,
  releaseId: 'release-1',
  generation: 1,
  dismissible: true,
});
const IDLE_OPERATION = Object.freeze({ status: 'idle' as const });
const PREPARED_PREVIEW = Object.freeze({
  snapshotId: 'snapshot_0123456789',
  previewId: 'preview_0123456789',
  planHash: 'a'.repeat(64),
});
type WorkshopPreviewTavernOperation = WorkshopPreviewContextValue['tavern']['operation'];
type Analysis = WorkshopPreviewContextValue['state']['analysis'];

const INITIALIZING: Analysis = { status: 'no-verdict', verdict: null, reason: 'initializing' };
const CHECKING: Analysis = { status: 'checking', verdict: null, reason: 'checking' };
const SETTLED: Analysis = { status: 'no-verdict', verdict: null, reason: 'pending-card-context' };

function createPreview(input: Readonly<{
  analysis?: Analysis;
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
      : SETTLED),
    projection: {
      ...createEmptyLocalPreviewProjectionV1(),
      capabilities: {
        repair: false,
        tavernApply: input.removalOnly
          ? { mode: 'package-removal', removePackageIds: ['mod:publisher.example'] }
          : input.applicable
            ? { mode: 'source-target' }
            : null,
      },
      diff: {
        groups: [],
        summary: { hasChanges: true, changedNodes: 2, changedEntries: 2, unchangedNodes: 1 },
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

function withAnalysis(preview: WorkshopPreviewContextValue, analysis: Analysis): WorkshopPreviewContextValue {
  return { ...preview, state: { ...preview.state, analysis } };
}

/** The slots a host lays out: the desktop actions, the phone dock and the status details. */
function renderPicker(preview: WorkshopPreviewContextValue) {
  const tree = (value: WorkshopPreviewContextValue) => (
    <TavernSnapshotPicker preview={value}>
      {({ action, details, mobileAction, previewAction }) => (
        <>
          <div role="group" aria-label="Desktop actions">{action}{previewAction}</div>
          <div role="group" aria-label="Phone dock">{mobileAction}</div>
          <div role="group" aria-label="Preview status">{details}</div>
        </>
      )}
    </TavernSnapshotPicker>
  );
  const view = renderWithNotices(tree(preview));
  return { ...view, rerender: (value: WorkshopPreviewContextValue) => view.rerender(tree(value)) };
}

/** A host that renders only the preview action and its feedback. */
function renderPreviewAction(preview: WorkshopPreviewContextValue) {
  const tree = (value: WorkshopPreviewContextValue) => (
    <TavernSnapshotPicker preview={value}>{({ previewAction }) => previewAction}</TavernSnapshotPicker>
  );
  const view = renderWithNotices(tree(preview));
  return { ...view, rerender: (value: WorkshopPreviewContextValue) => view.rerender(tree(value)) };
}

function renderStrictAction(preview: WorkshopPreviewContextValue) {
  const tree = (value: WorkshopPreviewContextValue) => (
    <StrictMode>
      <TavernSnapshotPicker preview={value}>{({ action }) => action}</TavernSnapshotPicker>
    </StrictMode>
  );
  const view = renderWithNotices(tree(preview));
  return { ...view, rerender: (value: WorkshopPreviewContextValue) => view.rerender(tree(value)) };
}

const desktop = () => within(screen.getByRole('group', { name: 'Desktop actions' }));
const phoneDock = () => within(screen.getByRole('group', { name: 'Phone dock' }));

describe('TavernSnapshotPicker capture', () => {
  it('delegates bridge activation to the Provider lifecycle', async () => {
    const preview = createPreview();
    renderStrictAction(preview);
    await waitFor(() => expect(preview.actions.activateTavernBridge).toHaveBeenCalled());
  });

  it('tells the Tavern host when bridge activation fails', async () => {
    const postMessage = vi.fn();
    const ownParent = Object.getOwnPropertyDescriptor(window, 'parent');
    Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } });
    try {
      const preview = createPreview();
      vi.mocked(preview.actions.activateTavernBridge)
        .mockRejectedValue(new TypeError('Listener registration failed'));
      renderPicker(preview);
      await waitFor(() => expect(postMessage).toHaveBeenCalledWith({
        schemaVersion: 1,
        data: {
          source: 'daoyuan-workshop-tavern-frame',
          type: 'startup-failed',
          reason: 'bridge-activation-failed',
        },
      }, '*'));
    } finally {
      if (ownParent) Object.defineProperty(window, 'parent', ownParent);
      else Reflect.deleteProperty(window, 'parent');
    }
  });

  it('does not capture while Preview is initializing or checking', async () => {
    const starting = createPreview({ analysis: INITIALIZING });
    const view = renderStrictAction(starting);
    await waitFor(() => expect(starting.actions.activateTavernBridge).toHaveBeenCalled());
    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    view.rerender(withAnalysis(starting, CHECKING));
    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('captures once when Preview settles, not again on a later render', async () => {
    const starting = createPreview({ analysis: INITIALIZING });
    const view = renderStrictAction(starting);
    const settled = withAnalysis(starting, SETTLED);
    view.rerender(settled);
    await waitFor(() => expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1));

    view.rerender(settled);
    expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1);
  });

  it('captures again on a new mount', async () => {
    const preview = createPreview();
    renderStrictAction(preview).unmount();
    await waitFor(() => expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledTimes(1));
    renderStrictAction(preview);
    await waitFor(() => expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledTimes(2));
  });

  it('waits for Tavern connection after Preview initialization settles', async () => {
    const starting = createPreview({ bridge: { status: 'connecting' } });
    const view = renderPicker(starting);
    expect(starting.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    view.rerender({ ...starting, tavern: { ...starting.tavern, bridge: READY_BRIDGE } });
    await waitFor(() => expect(starting.actions.captureTavernSnapshot).toHaveBeenCalledOnce());
  });

  it('reads the character again when asked', () => {
    const preview = createPreview();
    renderPicker(preview);
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    vi.mocked(preview.actions.captureTavernSnapshot).mockClear();

    fireEvent.click(desktop().getByRole('button', { name: t('read_current_character') }));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
  });

  it.each([
    ['connecting', createPreview({ bridge: { status: 'connecting' } }), busy(t('connecting'))],
    ['expired', createPreview({ bridge: { status: 'invalidated', reason: 'closed', dismissible: true } }), t('session_expired')],
    ['reading', createPreview({ operation: { status: 'capturing' } }), busy(t('reading'))],
  ] as const)('keeps the dock’s place, disabled, while %s', (_case, preview, label) => {
    renderPicker(preview);
    const action = phoneDock().getByRole('button', { name: label });
    expect(action).toBeDisabled();
    expect(desktop().getByRole('button', { name: label })).toBeDisabled();
  });

  it('marks the reading action busy', () => {
    renderPicker(createPreview({ operation: { status: 'capturing' } }));
    expect(phoneDock().getByRole('button', { name: busy(t('reading')) })).toHaveAttribute('aria-busy', 'true');
  });

  it('relabels capture after a Tavern baseline is available', () => {
    const preview = createPreview({ hasCard: true, snapshotAvailable: true });
    renderPicker(preview);
    expect(desktop().getByRole('button', { name: t('read_again') })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('does not replace a read-only preview with an automatic capture', () => {
    const preview = createPreview({ readOnly: true });
    renderPicker(preview);
    expect(desktop().getByRole('button', { name: t('read_current_character') })).toBeDisabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });
});

describe('TavernSnapshotPicker save', () => {
  it('does not offer apply without an imported Tavern baseline', () => {
    renderPicker(createPreview({ hasCard: true, applicable: true }));
    expect(screen.queryByRole('button', { name: t('apply_to_sillytavern') })).not.toBeInTheDocument();
  });

  it.each([
    ['a source-target plan', { applicable: true }],
    ['a removal-only unsupported Tavern card', { removalOnly: true }],
  ] as const)('prepares the save for %s', (_case, plan) => {
    const preview = createPreview({ hasCard: true, snapshotAvailable: true, ...plan });
    renderPicker(preview);
    fireEvent.click(desktop().getByRole('button', { name: t('apply_to_sillytavern') }));
    expect(preview.actions.prepareTavernApply).toHaveBeenCalledOnce();
  });

  const prepared = () => createPreview({
    applicable: true,
    snapshotAvailable: true,
    hasCard: true,
    operation: { status: 'prepared', preview: PREPARED_PREVIEW },
  });

  it('confirms a prepared save by its preview', () => {
    const preview = prepared();
    renderPreviewAction(preview);
    fireEvent.click(screen.getByRole('button', { name: t('confirm_apply_to_sillytavern') }));
    expect(preview.actions.applyTavernPrepared).toHaveBeenCalledWith(PREPARED_PREVIEW.previewId);
  });

  it('cancels a prepared save', () => {
    const preview = prepared();
    renderPreviewAction(preview);
    fireEvent.click(screen.getByRole('button', { name: t('cancel_apply') }));
    expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });

  it('projects a prepared operation across picker remounts', () => {
    const preview = prepared();
    renderPicker(preview).unmount();

    renderPicker(preview);
    expect(desktop().getByRole('button', { name: t('confirm_apply_to_sillytavern') })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent(t('diff.summary.counts', { adjustments: 2, entries: 2 }));
  });

  it('confirms a save that deletes the installation by the worldbook and what it restores and removes', () => {
    const retirement = { worldbookName: 'Workshop · Alice', replacementRestores: 2, extensionRemovals: 3 };
    renderPicker(createPreview({
      applicable: true,
      snapshotAvailable: true,
      hasCard: true,
      operation: { status: 'prepared', preview: PREPARED_PREVIEW, retirement },
    }));

    const notice = screen.getByRole('dialog');
    expect(notice).toHaveTextContent(t('retire_confirmation', {
      name: retirement.worldbookName, replacements: 2, extensions: 3,
    }));
    expect(notice).not.toHaveTextContent(t('diff.summary.counts', { adjustments: 2, entries: 2 }));
  });

  it('keeps a prepared save when its notice is closed', () => {
    const preview = prepared();
    renderPicker(preview);
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText(close));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(desktop().getByRole('button', { name: t('confirm_apply_to_sillytavern') })).toBeEnabled();
    expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it.each([
    ['mutating', 'writing_to_sillytavern_keep_tavern_open'],
    ['verifying', 'verifying_sillytavern_write_results'],
  ] as const)('keeps the %s operation running when its feedback is dismissed', (state, statusKey) => {
    const preview = createPreview({
      applicable: true,
      snapshotAvailable: true,
      operation: { status: 'applying', preview: PREPARED_PREVIEW, state: { state } },
    });
    const view = renderPicker(preview);

    expect(desktop().getByRole('button', { name: t('applying_to_sillytavern') })).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('cancel_apply') })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent(t(statusKey));
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText(close));
    view.rerender(preview);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(desktop().getByRole('button', { name: t('applying_to_sillytavern') })).toBeDisabled();
    expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it('allows cancelling an apply before the first persistent write', () => {
    const preview = createPreview({
      applicable: true,
      snapshotAvailable: true,
      operation: { status: 'applying', preview: PREPARED_PREVIEW, state: { state: 'preflight' } },
    });
    renderPicker(preview);

    expect(phoneDock().getByRole('button', { name: t('cancel_apply') })).toBeEnabled();
    fireEvent.click(desktop().getByRole('button', { name: t('cancel_apply') }));
    expect(preview.actions.cancelTavernPrepared).toHaveBeenCalledOnce();
  });
});

describe('TavernSnapshotPicker failures', () => {
  const checkIncomplete = { kind: 'text', key: 'checkIncomplete' } as const;

  it('keeps dismissed save progress quiet across phases while still showing a failure', () => {
    const operation = { status: 'applying', preview: PREPARED_PREVIEW, state: { state: 'mutating' } } as const;
    const preview = createPreview({ operation });
    const view = renderPreviewAction(preview);
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText(close));
    view.rerender({ ...preview, tavern: { ...preview.tavern, operation: { ...operation, state: { state: 'verifying' } } } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender({ ...preview, tavern: { ...preview.tavern, operation: { status: 'failed', action: 'apply', message: checkIncomplete } } });
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent(presentTestPreviewMessage(checkIncomplete, 'en'));
  });

  it('projects Provider-owned Tavern failures and leaves capture retryable', () => {
    const message = { kind: 'text', key: 'checkEngineFailed' } as const;
    const preview = createPreview({ operation: { status: 'failed', action: 'capture', message } });
    renderPicker(preview);

    expect(screen.getByRole('alert')).toHaveTextContent(presentTestPreviewMessage(message, 'en'));
    expect(screen.getByRole('group', { name: 'Preview status' })).toBeEmptyDOMElement();
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(close));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(desktop().getByRole('button', { name: t('read_current_character') })).toBeEnabled();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows a new failure after dismissing an earlier failure with the same message', () => {
    const failed = createPreview({ operation: { status: 'failed', action: 'prepare', message: checkIncomplete } });
    const view = renderPreviewAction(failed);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(close));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender({ ...failed, tavern: { ...failed.tavern, operation: { status: 'preparing' } } });
    view.rerender({ ...failed, tavern: { ...failed.tavern, operation: { ...failed.tavern.operation } } });
    expect(screen.getByRole('alert')).toHaveTextContent(presentTestPreviewMessage(checkIncomplete, 'en'));
  });
});
