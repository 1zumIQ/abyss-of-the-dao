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
import { replaceMessages } from '@daoyuan/previewer/workshop/session/useReplaceGuard';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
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
const FAILED_BRIDGE = {
  status: 'failed',
  reason: 'controller-incompatible',
  failure: { failureId: '76f711c7-fcef-4db4-902b-b0c67f956ae2', operation: 'connection_deadline', code: 'connection-timeout' },
} as const;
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
  undoDepth?: number;
  spentRevision?: number;
}> = {}): WorkshopPreviewContextValue {
  const hasCard = input.hasCard ?? input.snapshotAvailable ?? false;
  return createPreviewContextFixture({
    card: hasCard ? { status: 'exact', coreVersion: '5.2.0' } : null,
    readOnly: input.readOnly ?? false,
    undoDepth: input.undoDepth ?? 0,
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
        summary: { hasChanges: true, changedNodes: 2, changedEntries: 2 },
      },
    },
  }, {
    registry: { status: 'idle', error: null },
    tavern: {
      bridge: input.bridge ?? READY_BRIDGE,
      operation: input.operation ?? IDLE_OPERATION,
      snapshotAvailable: input.snapshotAvailable ?? false,
      ...(input.spentRevision !== undefined && { spentRevision: input.spentRevision }),
    },
    revision: 7,
  });
}

function withAnalysis(preview: WorkshopPreviewContextValue, analysis: Analysis): WorkshopPreviewContextValue {
  return { ...preview, state: { ...preview.state, analysis } };
}

/** The slots a host lays out: the desktop actions, the phone dock and what a phone sheet shows over its content. */
function renderPicker(preview: WorkshopPreviewContextValue, onReview?: () => void) {
  const tree = (value: WorkshopPreviewContextValue) => (
    <TavernSnapshotPicker onReview={onReview} preview={value}>
      {({ action, mobileAction, phoneNotice, previewAction }) => (
        <>
          <div role="group" aria-label="Desktop actions">{action}{previewAction}</div>
          <div role="group" aria-label="Phone dock">{mobileAction}</div>
          <div role="group" aria-label="Phone sheet">{phoneNotice}</div>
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
const phoneSheet = () => within(screen.getByRole('group', { name: 'Phone sheet' }));
const failureToast = () => within(screen.getByRole('alertdialog', { hidden: true }));
const replacing = (key: keyof typeof replaceMessages.en, parameters?: MessageParameters) => translate(replaceMessages, 'en', key, parameters);
const replaceDialog = () => screen.queryByRole('dialog', { name: replacing('title') });

describe('TavernSnapshotPicker capture', () => {
  it('delegates bridge activation to the Provider lifecycle', async () => {
    const preview = createPreview();
    renderStrictAction(preview);
    await waitFor(() => expect(preview.actions.activateTavernBridge).toHaveBeenCalled());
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
    ['failed', createPreview({ bridge: FAILED_BRIDGE }), t('connection_failed')],
    ['reading', createPreview({ operation: { status: 'capturing' } }), busy(t('reading'))],
  ] as const)('keeps the dock’s place, disabled, while %s', (_case, preview, label) => {
    renderPicker(preview);
    const action = phoneDock().getByRole('button', { name: label });
    expect(action).toBeDisabled();
    expect(desktop().getByRole('button', { name: label })).toBeDisabled();
  });

  it.each([
    ['could not start', FAILED_BRIDGE],
    ['broke its protocol', { status: 'invalidated', reason: 'protocol', dismissible: true, failure: FAILED_BRIDGE.failure }],
  ] as const)('offers the failure of a connection that %s to copy', (_case, bridge) => {
    renderPicker(createPreview({ bridge }));
    expect(screen.getByRole('alert')).toHaveTextContent(t('connection_failed_reopen'));
    expect(screen.getByRole('button', { name: t('copy_failure_details'), hidden: true })).toBeInTheDocument();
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

  it('repeats in the confirmation what saving does about Workshop Injection', () => {
    const preview = prepared();
    renderPicker({ ...preview, state: { ...preview.state, card: {
      status: 'exact', coreVersion: '5.7.1',
      injection: { live: { reason: null, affected: [], recovery: null }, pending: [{ kind: 'sync', from: '5.7.0', to: '5.7.1' }], resets: [] },
    } } });
    expect(screen.getByRole('dialog'))
      .toHaveTextContent(translate(configurationWorkbenchMessages, 'en', 'injection.pending.sync', { from: '5.7.0', to: '5.7.1' }));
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

describe('TavernSnapshotPicker review', () => {
  const prepared = createPreview({
    applicable: true, snapshotAvailable: true, operation: { status: 'prepared', preview: PREPARED_PREVIEW },
  });

  it('opens what the prepared save changes from its notification', () => {
    const onReview = vi.fn();
    renderPicker(prepared, onReview);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('review_changes') }));
    expect(onReview).toHaveBeenCalledOnce();
    expect(prepared.actions.cancelTavernPrepared).not.toHaveBeenCalled();
  });

  it('offers no review where the page has no place for it', () => {
    renderPicker(prepared);
    expect(screen.queryByRole('button', { name: t('review_changes') })).not.toBeInTheDocument();
  });
});

describe('TavernSnapshotPicker replacing unsaved work', () => {
  const dirty = (fields: Parameters<typeof createPreview>[0] = {}) => createPreview({ snapshotAvailable: true, undoDepth: 3, ...fields });
  const readAgain = () => fireEvent.click(desktop().getByRole('button', { name: t('read_again') }));

  it('says what another read discards and keeps the preview when backing out', () => {
    const preview = dirty();
    renderPicker(preview);
    readAgain();
    expect(replaceDialog()).toHaveTextContent(replacing('items', { count: 2 }));
    expect(replaceDialog()).toHaveTextContent(replacing('steps', { count: 3 }));
    expect(replaceDialog()).not.toHaveTextContent(replacing('prepared'));
    fireEvent.click(screen.getByRole('button', { name: replacing('keep') }));
    expect(replaceDialog()).not.toBeInTheDocument();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('reads once after the player agrees to discard the work', () => {
    const preview = dirty();
    renderPicker(preview);
    readAgain();
    fireEvent.click(screen.getByRole('button', { name: replacing('confirmTavern') }));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
  });

  it('reads over work newer than the failed read only after asking', () => {
    const preview = dirty({ snapshotAvailable: false, hasCard: true, spentRevision: 6 });
    renderPicker(preview);
    readAgain();
    expect(replaceDialog()).toHaveTextContent(replacing('steps', { count: 3 }));
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('asks before another read drops a save waiting for confirmation', () => {
    const preview = dirty({ undoDepth: 0, applicable: true, operation: { status: 'prepared', preview: PREPARED_PREVIEW } });
    renderPicker(preview);
    readAgain();
    expect(replaceDialog()).toHaveTextContent(replacing('prepared'));
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it.each([
    ['nothing was adjusted', dirty({ undoDepth: 0 })],
    ['the failed read before it took the same work', dirty({ snapshotAvailable: false, hasCard: true, spentRevision: 7 })],
  ])('reads at once when %s', (_name, preview) => {
    renderPicker(preview);
    vi.mocked(preview.actions.captureTavernSnapshot).mockClear();
    readAgain();
    expect(replaceDialog()).not.toBeInTheDocument();
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
  });
});

describe('TavernSnapshotPicker failures', () => {
  const checkIncomplete = { kind: 'text', key: 'checkIncomplete' } as const;
  const unconfirmed: WorkshopPreviewTavernOperation = { status: 'failed', action: 'apply', message: checkIncomplete };

  it('offers only another read after a failure retired the baseline', () => {
    const preview = createPreview({ hasCard: true, operation: unconfirmed });
    renderPicker(preview);
    fireEvent.click(failureToast().getByRole('button', { name: t('read_again'), hidden: true }));
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    expect(preview.actions.applyTavernPrepared).not.toHaveBeenCalled();
  });

  it.each([
    ['the baseline still stands', createPreview({ snapshotAvailable: true, operation: unconfirmed })],
    ['the session has ended', createPreview({
      hasCard: true, operation: unconfirmed, bridge: { status: 'invalidated', reason: 'closed', dismissible: false },
    })],
  ])('offers no read from the failure when %s', (_name, preview) => {
    renderPicker(preview);
    expect(failureToast().queryByRole('button', { name: t('read_again'), hidden: true })).not.toBeInTheDocument();
  });

  it('shows the failure in the phone sheet, dismissed together with its notification', () => {
    renderPicker(createPreview({ hasCard: true, operation: unconfirmed }));
    const sheet = phoneSheet();
    expect(sheet.getByText(presentTestPreviewMessage(checkIncomplete, 'en'))).toBeVisible();
    expect(sheet.getByRole('button', { name: t('read_again') })).toBeEnabled();
    // The notification alone announces it.
    expect(sheet.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(sheet.getByRole('button', { name: translate(uiMessages, 'en', 'dismissNotice') }));
    expect(screen.queryByText(presentTestPreviewMessage(checkIncomplete, 'en'))).not.toBeInTheDocument();
  });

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
