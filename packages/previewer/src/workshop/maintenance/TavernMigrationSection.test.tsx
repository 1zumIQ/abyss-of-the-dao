/** @vitest-environment jsdom */

import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
  WorkshopTavernResetGap,
} from '@daoyuan/domain/tavern';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { diagnosticsMessages, uiMessages } from '@daoyuan/ui/messages';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

import { publishCapturedDirectoryInjection } from '@daoyuan/previewer/workshop/client/directory-injection-status';
import {
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { WorkshopTavernBridgeActionError } from '@daoyuan/previewer/workshop/client/errors';
import type {
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernMutationTerminal,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';

import { createWorkshopTavernMaintenanceStore } from './maintenance-store';
import { tavernMigrationMessages } from './messages';
import { TavernMigrationSection } from './TavernMigrationSection';

vi.mock('@daoyuan/workshop-client/shell/NavigationLink', () => ({
  NavigationLink: ({ children, href, onClick }: Readonly<{
    children: ReactNode;
    href: string;
    onClick?: () => void;
  }>) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
}));

const t = (key: keyof typeof tavernMigrationMessages.en, parameters?: MessageParameters) => (
  translate(tavernMigrationMessages, 'en', key, parameters)
);

function startsWith(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u');
}

const worldbook = (handle: string) => `DaoYuan Workshop · ${handle}`;

function record(
  handle: string,
  overrides: Partial<WorkshopTavernInstallationRecordV1> = {},
): WorkshopTavernInstallationRecordV1 {
  return {
    handle,
    worldbookName: worldbook(handle),
    nameTruncated: false,
    status: 'bound',
    reasons: [],
    owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: true, linkingCardCount: 1 },
    installation: {
      revision: 1,
      packages: [{ packageId: 'mod:pub.one', displayName: 'One', version: '1.0.0', installationOwnership: 'manual' }],
    },
    actions: [],
    ...overrides,
  };
}

function inspection(records: WorkshopTavernInstallationRecordV1[], managedHandle: string | null = null) {
  return {
    inspectionId: 'inspection_0123456789',
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Alice', managedHandle, ownershipBlocked: false },
    records,
    omittedRecordCount: 0,
  } satisfies WorkshopTavernInstallationInspectionV1;
}

const READY: WorkshopTavernBridgeState = {
  status: 'ready',
  releaseId: 'release-1',
  generation: 3,
  dismissible: true,
  installationMaintenance: true,
  installationReset: true,
};

function renderSection(
  current: WorkshopTavernInstallationInspectionV1,
  bridgeState: WorkshopTavernBridgeState = READY,
  options: Readonly<{
    inspectFailure?: Error;
    reportingAvailable?: boolean;
    resetWorldbookNames?: string[];
    resetGaps?: readonly WorkshopTavernResetGap[];
    readCurrentCardManifest?: (cardName: string) => Promise<unknown>;
  }> = {},
) {
  const terminals = new Set<(terminal: WorkshopTavernMutationTerminal) => void>();
  const cancellations = new Set<() => void>();
  const fake = {
    getSnapshot: () => bridgeState,
    subscribe: () => () => undefined,
    subscribeMutationTerminals: (listener: (terminal: WorkshopTavernMutationTerminal) => void) => {
      terminals.add(listener);
      return () => terminals.delete(listener);
    },
    subscribeCancellations: (listener: () => void) => {
      cancellations.add(listener);
      return () => cancellations.delete(listener);
    },
    inspectInstallations: vi.fn(async () => current),
    prepareMaintenance: vi.fn<WorkshopTavernBridgeClient['prepareMaintenance']>(async (inspectionId, repairs) => ({
      inspectionId,
      previewId: 'preview_0123456789',
      planHash: 'c'.repeat(64),
      summary: {
        bind: repairs.filter(({ op }) => op === 'bind').length,
        unbind: repairs.filter(({ op }) => op === 'unbind').length,
        detach: repairs.filter(({ op }) => op === 'detach').length,
        delete: repairs.filter(({ op }) => op === 'delete').length,
      },
    })),
    prepareReset: vi.fn(async (inspectionId: string) => ({
      inspectionId,
      previewId: 'preview_reset_012345',
      planHash: 'd'.repeat(64),
      summary: {
        worldbooks: 1,
        worldbookNames: options.resetWorldbookNames ?? ['Book'],
        coreWorldbookEntries: 0,
        coreRegexes: 0,
        coreScripts: 0,
        exclusiveRegexes: 1,
        exclusiveScripts: 0,
        coreRestoreAvailable: options.resetGaps === undefined,
        ...(options.resetGaps && { gaps: options.resetGaps }),
      },
    })),
    prepareGlobalReset: vi.fn<WorkshopTavernBridgeClient['prepareGlobalReset']>(),
    applyMaintenance: vi.fn(async (previewId: string) => ({ previewId, inspection: current })),
  };
  if (options.inspectFailure !== undefined) fake.inspectInstallations.mockRejectedValueOnce(options.inspectFailure);
  const store = createWorkshopTavernMaintenanceStore(fake);
  const onNavigateToPreview = vi.fn();
  const { unmount } = render(
    <DiagnosticsUploadAvailability available={options.reportingAvailable ?? false}>
      <TavernMigrationSection
        onNavigateToPreview={onNavigateToPreview}
        readCurrentCardManifest={options.readCurrentCardManifest}
        store={store}
      />
    </DiagnosticsUploadAvailability>,
  );
  return {
    fake, store, unmount, onNavigateToPreview,
    cancel() {
      for (const listener of cancellations) listener();
    },
  };
}

// The open view is remembered for the page's life; every test starts on a fresh page.
afterEach(() => forgetRememberedState());

function openView(view: 'view.doctor' | 'view.migrate' | 'view.reset') {
  fireEvent.click(screen.getByRole('button', { name: startsWith(t(view)) }));
}

describe('Settings › Migration section', () => {
  it('previews a reset for the current card and prepares its deletions', async () => {
    const current = record('reset_012345', { actions: ['delete'] });
    const { fake } = renderSection(inspection([current], current.handle));
    openView('view.reset');
    await screen.findByText(t('reset.previewTitle'));
    fireEvent.click(screen.getByRole('button', { name: t('reset.button') }));
    await screen.findByRole('button', { name: t('reset.confirm') });
    expect(fake.prepareReset).toHaveBeenCalledWith('inspection_0123456789', undefined);
  });

  it('prepares a reset without a manifest that cannot be read, reports why and names what the reset leaves out', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => consoleError.mockRestore());
    const failure = new Error('Registry card manifest unavailable');
    const current = record('reset_012345', { actions: ['delete'] });
    const { fake } = renderSection(inspection([current], current.handle), READY, {
      readCurrentCardManifest: () => Promise.reject(failure),
      resetGaps: ['card-source-unavailable', 'scripts-unreadable'],
    });
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.button') }));

    const gaps = await screen.findByRole('list', { name: t('reset.gaps') });
    expect(within(gaps).getAllByRole('listitem').map((item) => item.textContent))
      .toEqual([t('reset.gap.card-source-unavailable'), t('reset.gap.scripts-unreadable')]);
    expect(fake.prepareReset).toHaveBeenCalledWith('inspection_0123456789', undefined);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('card_manifest_read'), failure);
  });

  it('shows a failed connection as an error with its report to copy', () => {
    renderSection(inspection([]), {
      status: 'failed', reason: 'controller-incompatible', failure: { operation: 'connection_deadline', code: 'connection-timeout' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(t('connection.failed'));
    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeInTheDocument();
  });

  it('lists what every host deletes, and counts what every host keeps', async () => {
    const owner = record('x').owner;
    renderSection(inspection([
      record('alone_01234'),
      record('claimed_0123', { status: 'orphan', owner: { ...owner, linkedByCurrentCard: false, linkingCardCount: 0 } }),
      record('shared_0123', { owner: { ...owner, linkingCardCount: 2 } }),
      record('dangling_01', { status: 'dangling' }),
      record('unread_0123', { status: 'unreadable' }),
      record('others_0123', { owner: { ...owner, relation: 'other', linkedByCurrentCard: false } }),
    ], 'alone_01234'));
    openView('view.reset');
    const preview = await screen.findByRole('region', { name: t('reset.previewTitle') });
    expect(within(preview).getAllByText(startsWith('DaoYuan Workshop · ')).map((name) => name.textContent)).toEqual([
      worldbook('alone_01234'),
      worldbook('claimed_0123'),
    ]);
    expect(preview).toHaveTextContent(t('reset.previewDescription', { count: 2 }));
    expect(preview).toHaveTextContent(t('reset.kept', { count: 3 }));
  });

  it.each([
    ['another card’s links are unknown', record('maybe_01234'), 'current-card' as const],
    ['one other card links it', record('maybe_01234', {
      status: 'ambiguous', owner: { ...record('x').owner, linkedByCurrentCard: false, linkingCardCount: 1 },
    }), 'all-cards' as const],
  ])('shows a book as possibly deleted while %s, until an older host’s plan deletes it', async (_name, current, characterLinks) => {
    renderSection({
      ...inspection([current]),
      coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks },
    }, READY, { resetWorldbookNames: [current.worldbookName] });
    openView('view.reset');
    const preview = await screen.findByRole('region', { name: t('reset.previewTitle') });
    expect(preview).toHaveTextContent(t('reset.previewUpTo', { count: 1 }));
    expect(preview).toHaveTextContent(t('reset.possible', { count: 1 }));
    expect(preview).not.toHaveTextContent('Not deleted');
    expect(within(preview).getByText(current.worldbookName)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: startsWith(t('view.reset')) })).toHaveTextContent('(1)');

    fireEvent.click(screen.getByRole('button', { name: t('reset.button') }));
    await screen.findByRole('button', { name: t('reset.confirm') });
    expect(preview).toHaveTextContent(t('reset.previewDescription', { count: 1 }));
    expect(preview).not.toHaveTextContent('Possibly deleted');
    expect(preview).not.toHaveTextContent('Not deleted');
    expect(within(preview).getByText(current.worldbookName)).toBeInTheDocument();
  });

  it('names a possibly deleted book as kept once the plan leaves it out', async () => {
    const current = record('maybe_01234');
    renderSection({
      ...inspection([current], current.handle),
      coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'current-card' },
    });
    openView('view.reset');
    const preview = await screen.findByRole('region', { name: t('reset.previewTitle') });
    // The fake plan deletes another book only.
    fireEvent.click(screen.getByRole('button', { name: t('reset.button') }));
    await screen.findByRole('button', { name: t('reset.confirm') });
    expect(preview).toHaveTextContent(t('reset.kept', { count: 1 }));
    expect(within(preview).getByText(current.worldbookName)).toBeInTheDocument();
  });

  it('names every kept book inside the confirmation, and none it deletes', async () => {
    const { owner } = record('x');
    const deleted = record('alone_01234');
    const kept = [
      record('shared_0123', { owner: { ...owner, linkingCardCount: 2 } }),
      record('claimed_0123', { status: 'orphan', owner: { ...owner, linkedByCurrentCard: false, linkingCardCount: 1 } }),
    ];
    const other = record('others_0123', { owner: { ...owner, relation: 'other', linkedByCurrentCard: false } });
    const { store } = renderSection(inspection([deleted, ...kept, other], deleted.handle), READY, { resetWorldbookNames: [deleted.worldbookName] });
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.button') }));

    const dialog = await screen.findByRole('dialog', { name: t('reset.confirmTitle') });
    const list = within(dialog).getByRole('list', { name: t('reset.kept', { count: 2 }) });
    const names = within(list).getAllByRole('listitem').map((item) => item.textContent);
    expect(names).toEqual(kept.map(({ worldbookName }) => expect.stringContaining(worldbookName)));
    expect(dialog).not.toHaveTextContent(deleted.worldbookName);
    expect(dialog).not.toHaveTextContent(other.worldbookName);
    act(() => { store.discardPrepared(); });
  });

  it('shows no kept list in the confirmation when the plan deletes every book', async () => {
    const current = record('alone_01234');
    renderSection(inspection([current], current.handle), READY, { resetWorldbookNames: [current.worldbookName] });
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.button') }));
    const dialog = await screen.findByRole('dialog', { name: t('reset.confirmTitle') });
    expect(within(dialog).queryByRole('list')).not.toBeInTheDocument();
  });

  it('asks for a script update when the host cannot maintain installations', () => {
    const { fake } = renderSection(inspection([]), { ...READY, installationMaintenance: undefined });
    expect(screen.getByText(t('unsupportedTitle'))).toBeInTheDocument();
    expect(fake.inspectInstallations).not.toHaveBeenCalled();
  });

  describe('the installation list', () => {
    function renderListing() {
      const unreadable = record('unread_01234', {
        status: 'unreadable',
        reasons: ['worldbook-unreadable'],
        owner: { relation: 'unknown', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
        installation: null,
        diagnostic: { stage: 'ownership-scan', reason: 'host-request-failed' },
      });
      const other = record('other_012345', {
        owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
      });
      const bound = record('bound_012345', { diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-json-invalid' } });
      return renderSection({
        ...inspection([bound, other, unreadable], 'bound_012345'),
        coverage: { worldbooksComplete: false, omittedWorldbookCount: 2, characterLinks: 'current-card' },
      });
    }

    it('opens on the Extensions view', async () => {
      renderListing();
      await screen.findByRole('region', { name: t('group.currentCard') });
      expect(screen.getByRole('button', { name: startsWith(t('view.installations')) })).toHaveAttribute('aria-pressed', 'true');
    });

    it('lists this card’s installation with its status, owner and packages', async () => {
      renderListing();
      const thisCard = await screen.findByRole('region', { name: t('group.currentCard') });
      const [bound] = within(thisCard).getAllByRole('listitem');
      expect(within(bound!).getByText(t('status.bound'))).toBeInTheDocument();
      expect(within(bound!).getByText(t('currentCard'))).toBeInTheDocument();
      expect(within(bound!).getByText(worldbook('bound_012345'))).toBeInTheDocument();
      const packages = within(bound!).getByRole('list', { name: t('packages') });
      expect(within(packages).getByText('One')).toBeInTheDocument();
      expect(within(packages).getByText('1.0.0')).toBeInTheDocument();
    });

    it('lists other worldbooks by their owner, and says when one could not be read', async () => {
      renderListing();
      const others = await screen.findByRole('region', { name: t('group.others') });
      expect(within(others).getByText('Bob')).toBeInTheDocument();
      expect(within(others).getByText(t('status.unreadable'))).toBeInTheDocument();
      expect(within(others).getByText(t('unreadableDiagnostic'))).toBeInTheDocument();
    });

    it('says why the results are incomplete', async () => {
      renderListing();
      const notice = await screen.findByRole('region', { name: t('coverage.title') });
      expect(notice).toHaveTextContent(t('coverage.omittedWorldbooks', { count: 2 }));
      expect(notice).toHaveTextContent(t('coverage.linksCurrentOnly'));
      expect(notice).toHaveTextContent(t('coverage.linksResponseInvalid'));
    });

    it('sums up the current card’s installation', async () => {
      renderListing();
      expect(await screen.findByText(t('card.installed', { count: 1 }))).toBeInTheDocument();
    });
  });

  describe('with an unreadable unlinked candidate', () => {
    async function renderUnchecked() {
      const unreadable = record('unread_01234', {
        status: 'unreadable',
        reasons: ['worldbook-unreadable'],
        owner: { relation: 'unknown', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
        installation: null,
        diagnostic: {
          stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-http-error', providerStatus: 500,
        },
      });
      const rendered = renderSection({
        ...inspection([record('bound_012345', { actions: ['delete'] }), unreadable], 'bound_012345'),
        coverage: { worldbooksComplete: false, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
      });
      await screen.findByText(worldbook('bound_012345'));
      return rendered;
    }

    it('explains that the unreadable book left the ownership check incomplete', async () => {
      await renderUnchecked();
      openView('view.doctor');
      const unchecked = screen.getByRole('region', { name: t('doctor.uncheckedTitle') });
      expect(unchecked).toHaveTextContent(t('doctor.uncheckedDescription', { count: 1 }));
      expect(within(unchecked).getByText(worldbook('unread_01234'))).toBeInTheDocument();
      expect(within(unchecked).getByText(t('unreadableDiagnostic'))).toBeInTheDocument();
      expect(screen.queryByText(t('doctor.healthyTitle'))).not.toBeInTheDocument();
    });

    it('names the unreadable book as the reason the results are incomplete', async () => {
      await renderUnchecked();
      const notice = screen.getByRole('region', { name: t('coverage.title') });
      expect(notice).toHaveTextContent(t('coverage.unreadableWorldbooks', { count: 1 }));
      expect(notice).not.toHaveTextContent(t('coverage.omittedWorldbooks', { count: 0 }));
    });
  });

  describe('choosing between candidate worldbooks', () => {
    async function renderCandidates() {
      const linked = record('linked_01234', { status: 'ambiguous', reasons: ['multiple-candidates'], actions: ['detach'] });
      const unlinked = record('unlinked_012', {
        status: 'ambiguous',
        reasons: ['unbound', 'multiple-candidates'],
        owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
        actions: ['bind', 'detach'],
      });
      const candidates = inspection([linked, unlinked]);
      const rendered = renderSection(candidates);
      await screen.findByText(worldbook('linked_01234'));
      openView('view.doctor');
      return { ...rendered, candidates };
    }

    async function keepUnlinked() {
      const choices = await screen.findByRole('radiogroup', { name: t('doctor.chooseTitle') });
      fireEvent.click(within(choices).getByRole('radio', { name: t('doctor.keepLabel', { name: worldbook('unlinked_012') }) }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: t('doctor.keep') }));
      });
    }

    it('confirms nothing until a worldbook is chosen', async () => {
      await renderCandidates();
      expect(screen.getByText(t('doctor.chooseDescription'))).toBeInTheDocument();
      expect(screen.getByRole('button', { name: t('doctor.keep') })).toBeDisabled();
    });

    it('prepares a complete repair set that keeps the chosen candidate', async () => {
      const { fake } = await renderCandidates();
      await keepUnlinked();
      expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
        { op: 'detach', handle: 'linked_01234' },
        { op: 'bind', handle: 'unlinked_012' },
      ]);
    });

    it('uses a fresh inspection for repairs after leaving Settings and cancelling Local Preview', async () => {
      const { fake, store, cancel, unmount, onNavigateToPreview, candidates } = await renderCandidates();
      fake.prepareMaintenance.mockRejectedValueOnce(new WorkshopTavernBridgeActionError('stale', false));
      await keepUnlinked();
      expect(screen.getByRole('alert')).toHaveTextContent(t('failureTitle'));
      unmount();
      cancel();
      fake.inspectInstallations.mockResolvedValueOnce({ ...candidates, inspectionId: 'inspection_refreshed' });

      render(<TavernMigrationSection onNavigateToPreview={onNavigateToPreview} store={store} />);
      await keepUnlinked();

      expect(fake.prepareMaintenance).toHaveBeenLastCalledWith('inspection_refreshed', [
        { op: 'detach', handle: 'linked_01234' },
        { op: 'bind', handle: 'unlinked_012' },
      ]);
    });

    it('confirms the repair’s summary and saves it', async () => {
      const { fake } = await renderCandidates();
      await keepUnlinked();
      const dialog = await screen.findByRole('dialog', { name: t('confirm.title') });
      expect(dialog).toHaveTextContent(t('summary.bind', { count: 1 }));
      expect(dialog).toHaveTextContent(t('summary.detach', { count: 1 }));
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: t('confirm.apply') }));
      });
      expect(fake.applyMaintenance).toHaveBeenCalledWith('preview_0123456789', 'c'.repeat(64), expect.any(Function));
      expect(await screen.findByText(t('completed'))).toBeInTheDocument();
    });

    // A repair's first binding write can meet a native settings save: waiting
    // clears a pending one, and only a Tavern reload one whose outcome is unknown.
    // Met while draining the binding's own save, after its readback, the
    // binding may have taken effect, so the notice never says it was not written.
    it.each([
      { origin: 'settings-save-pending', checkpoint: 'settings-admission', shown: /wait until Tavern finishes saving/iu, hidden: /refresh Tavern/iu },
      { origin: 'settings-save-indeterminate', checkpoint: 'settings-admission', shown: /refresh Tavern/iu, hidden: /wait until Tavern finishes saving/iu },
      { origin: 'settings-save-indeterminate', checkpoint: 'settings-receipt', shown: /whether it took effect is unknown.*refresh Tavern/iu, hidden: /nothing was written/iu },
    ] as const)('says how to clear a repair refused by a $origin settings save at $checkpoint', async ({
      origin, checkpoint, shown, hidden,
    }) => {
      const { fake } = await renderCandidates();
      fake.applyMaintenance.mockRejectedValueOnce(new WorkshopTavernBridgeActionError('stale', false, {
        stage: 'apply-write', field: 'worldbook-bindings', reason: 'conflict-target-changed',
      }, 'action_repair_refused_01', {
        persistence: {
          status: 'recorded', completion: 'not-submitted', confirmedWriteCount: 0, omittedWriteCount: 0,
          writes: [{ target: 'character-binding', outcome: 'conflict-not-applied', elapsedMs: 1 }],
        },
        conflict: { status: 'recorded', origin, checkpoint },
      }));
      await keepUnlinked();
      const dialog = await screen.findByRole('dialog', { name: t('confirm.title') });
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: t('confirm.apply') }));
      });
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(shown);
      expect(alert).not.toHaveTextContent(hidden);
    });
  });

  describe('deleting a worldbook', () => {
    async function renderDetached() {
      const released = record('detached_012', {
        status: 'detached',
        owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
        actions: ['delete'],
      });
      const rendered = renderSection(inspection([released]));
      await screen.findByText(worldbook('detached_012'));
      openView('view.doctor');
      return rendered;
    }

    it('finds no issues in a worldbook nothing binds', async () => {
      await renderDetached();
      expect(screen.getByText(t('doctor.healthyTitle'))).toBeInTheDocument();
    });

    it.each([
      { reason: 'managed-worldbook-missing', affected: [], recovery: 'record' },
      { reason: 'managed-worldbook-unbound', affected: [], recovery: 'relink' },
    ] as const)('repeats why chat cannot filter the directories beside healthy bindings: $reason', async (status) => {
      publishCapturedDirectoryInjection(status);
      onTestFinished(() => publishCapturedDirectoryInjection(null));
      await renderDetached();
      // Both stand: each says what it checked, and the entries' says it is the last read's.
      expect(screen.getByText(t('doctor.healthyTitle'))).toBeInTheDocument();
      expect(screen.getByText(t('doctor.healthy'))).toBeInTheDocument();
      expect(screen.getByText(describeDirectoryInjection(status, 'en')!)).toBeInTheDocument();
      expect(screen.getByText(t('doctor.entriesRead'))).toBeInTheDocument();
      // Another read, a repair or another character retires it.
      act(() => publishCapturedDirectoryInjection({ reason: null, affected: [], recovery: null }));
      expect(screen.queryByText(describeDirectoryInjection(status, 'en')!)).not.toBeInTheDocument();
      expect(screen.queryByText(t('doctor.entriesRead'))).not.toBeInTheDocument();
      expect(screen.getByText(t('doctor.entriesElsewhere'))).toBeInTheDocument();
    });

    it('opens the configuration page for the installed entries without another inspection', async () => {
      const { fake, onNavigateToPreview } = await renderDetached();
      const link = screen.getByRole('link', { name: t('doctor.openEntries') });
      expect(link).toHaveAttribute('href', expect.stringMatching(/\/workshop\/configurations$/u));
      link.addEventListener('click', event => event.preventDefault());
      fireEvent.click(link);
      expect(onNavigateToPreview).toHaveBeenCalledOnce();
      expect(fake.inspectInstallations).toHaveBeenCalledOnce();
    });

    it('confirms a deletion as irreversible and cancels without writing', async () => {
      const { fake } = await renderDetached();
      fireEvent.click(screen.getByText(t('doctor.deleteTitle')));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: t('doctor.deleteLabel', { name: worldbook('detached_012') }) }));
      });
      expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
        { op: 'delete', handle: 'detached_012' },
      ]);
      const dialog = await screen.findByRole('dialog', { name: t('delete.title') });
      expect(dialog).toHaveTextContent(t('delete.irreversible'));
      fireEvent.click(within(dialog).getByRole('button', { name: translate(uiMessages, 'en', 'cancel') }));
      expect(fake.applyMaintenance).not.toHaveBeenCalled();
    });
  });

  it('hands a source’s manual packages to Local Preview', async () => {
    const source = record('source_01234', {
      owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
      actions: ['migration-source'],
    });
    const { onNavigateToPreview } = renderSection(inspection([source]));
    await screen.findByText(worldbook('source_01234'));
    openView('view.migrate');

    expect(screen.getByRole('button', { name: t('migrate.review') })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Bob/u }));
    fireEvent.click(screen.getByRole('link', { name: t('migrate.review') }));

    expect(onNavigateToPreview).toHaveBeenCalledOnce();
    expect(takeWorkshopMigrationHandoff()).toEqual({
      sourceLabel: 'Bob',
      packages: [{ packageId: 'mod:pub.one', displayName: 'One' }],
      bridgeSession: { releaseId: 'release-1', generation: 3 },
    });
  });

  it('offers a switch-only source without requiring any manually installed package', async () => {
    const switches = [{ entryId: 'peach', enabled: false }];
    const { fake } = renderSection({
      ...inspection([record('other_012345')]),
      switchSources: [{ recordHandle: null, label: '5.6.0 (1)', switches }],
    });
    await screen.findByText(worldbook('other_012345'));
    openView('view.migrate');
    fireEvent.click(screen.getByRole('radio', { name: /5\.6\.0/u }));
    expect(screen.getByRole('checkbox', { name: t('migrate.switches', { count: 1 }) })).toBeChecked();
    fireEvent.click(screen.getByRole('link', { name: t('migrate.review') }));
    expect(takeWorkshopMigrationHandoff()).toMatchObject({ switches, packages: [] });
    expect(fake.applyMaintenance).not.toHaveBeenCalled();
  });

  describe('a failed check', () => {
    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    async function renderFailedCheck(reportingAvailable: boolean) {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>('not-captured');
      setWorkshopClientRemoteReporter(reporter);
      renderSection(inspection([]), READY, {
        reportingAvailable,
        inspectFailure: new WorkshopTavernBridgeActionError('host-incompatible', false, {
          stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-http-error',
        }, 'action_0123456789'),
      });
      return { reporter, alert: await screen.findByRole('alert') };
    }

    it('sends the failure under the diagnostic ID its copied report shows', async () => {
      const clipboard = { text: '' };
      vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { clipboard.text = text; } } });
      const { reporter, alert } = await renderFailedCheck(true);
      await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })); });
      const copiedId = /^Diagnostic ID: (\S+)$/mu.exec(clipboard.text)?.[1];
      reporter.settleAs('accepted');
      const earlier = reporter.reports.length;

      await act(async () => { fireEvent.click(within(alert).getByRole('switch')); });

      expect(copiedId).toEqual(expect.any(String));
      expect(reporter.reports.slice(earlier).map(({ failure }) => failure)).toEqual([expect.objectContaining({
        failureId: copiedId, operation: 'tavern_inspect_installations',
      })]);
    });

    it('offers no send when the deployment cannot report', async () => {
      const { alert } = await renderFailedCheck(false);

      expect(within(alert).queryByRole('switch')).not.toBeInTheDocument();
      expect(within(alert).getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeEnabled();
    });
  });

  describe('with partial character links', () => {
    async function renderPartialLinks() {
      const source = record('renamed_01234', {
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
        status: 'invalid', reasons: ['name-mismatch'],
        owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
      });
      const rendered = renderSection({
        ...inspection([record('bound_012345', { actions: ['delete'] }), source], 'bound_012345'),
        coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'current-card' },
      });
      await screen.findByText(startsWith(t('coverage.linksTimeout')));
      return rendered;
    }

    it('copies an anomalous source without touching the current installation', async () => {
      const { fake } = await renderPartialLinks();
      fireEvent.click(screen.getByRole('button', { name: t('coverage.continue') }));
      fireEvent.click(screen.getByRole('radio', { name: /renamed_01234/u }));
      fireEvent.click(screen.getByRole('link', { name: t('migrate.review') }));
      expect(takeWorkshopMigrationHandoff()?.packages).toEqual([
        { packageId: 'mod:pub.one', displayName: 'One' },
      ]);
      expect(fake.applyMaintenance).not.toHaveBeenCalled();
    });

    it('checks again from the incomplete-results notice', async () => {
      const { fake } = await renderPartialLinks();
      const checks = fake.inspectInstallations.mock.calls.length;
      const notice = screen.getByRole('region', { name: t('coverage.title') });
      await act(async () => fireEvent.click(within(notice).getByRole('button', { name: t('refresh') })));
      expect(fake.inspectInstallations).toHaveBeenCalledTimes(checks + 1);
    });
  });
});
