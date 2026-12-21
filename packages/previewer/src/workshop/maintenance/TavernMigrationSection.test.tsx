/** @vitest-environment jsdom */

import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
  WorkshopTavernResetSummaryV1,
} from '@daoyuan/domain/tavern';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload';
import { uiMessages } from '@daoyuan/ui/messages';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

import {
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import { takeWorkshopInstallationDeletionHandoff } from '@daoyuan/previewer/workshop/client/installation-deletion-handoff';
import { WorkshopTavernBridgeActionError } from '@daoyuan/previewer/workshop/client/errors';
import type {
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernMutationTerminal,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';

import { createWorkshopTavernMaintenanceStore, type WorkshopCardManifestLoader } from './maintenance-store';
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
};

const RESET_SUMMARY = {
  worldbooks: 1,
  coreWorldbookEntries: 2,
  coreRegexes: 0,
  coreScripts: 1,
  regexes: 3,
  scripts: 0,
  replacements: 2,
  coreRestore: true,
} satisfies WorkshopTavernResetSummaryV1;

function renderSection(
  current: WorkshopTavernInstallationInspectionV1,
  bridgeState: WorkshopTavernBridgeState = READY,
  options: Readonly<{
    inspectFailure?: Error;
    reportingAvailable?: boolean;
    resetSummary?: WorkshopTavernResetSummaryV1;
    loadCardManifest?: WorkshopCardManifestLoader;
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
    prepareMaintenance: vi.fn(async (inspectionId: string, repairs: readonly { op: string }[]) => ({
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
      previewId: 'preview_reset_0123',
      planHash: 'd'.repeat(64),
      summary: options.resetSummary ?? RESET_SUMMARY,
    })),
    applyMaintenance: vi.fn(async (previewId: string) => ({ previewId, inspection: current })),
  };
  if (options.inspectFailure !== undefined) fake.inspectInstallations.mockRejectedValueOnce(options.inspectFailure);
  const store = createWorkshopTavernMaintenanceStore(fake as unknown as WorkshopTavernBridgeClient);
  const onNavigateToPreview = vi.fn();
  const { unmount } = render(
    <DiagnosticsUploadAvailability available={options.reportingAvailable ?? false}>
      <TavernMigrationSection
        loadCardManifest={options.loadCardManifest}
        onNavigateToPreview={onNavigateToPreview}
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
  it('prepares a reset with the registered card\'s manifest and confirms it at high risk', async () => {
    const card = CARD_MANIFEST_REGISTRY.at(-1)!;
    const manifest = { coreVersion: card.coreVersion } as unknown as PublishedCardManifest;
    const loadCardManifest = vi.fn(async () => manifest);
    const { fake } = renderSection({ ...inspection([]), currentCard: { displayName: card.formalName, managedHandle: null, ownershipBlocked: false } }, READY, { loadCardManifest });
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.prepare') }));
    const dialog = await screen.findByRole('dialog', { name: t('reset.confirmTitle') });
    expect(loadCardManifest).toHaveBeenCalledWith(card.coreVersion);
    expect(fake.prepareReset).toHaveBeenCalledWith('inspection_0123456789', manifest);
    expect(within(dialog).getByText(new RegExp(t('reset.count.regexes', { count: 3 }), 'u'))).toBeInTheDocument();
  });

  it('applies a confirmed reset through the prepared maintenance plan', async () => {
    const { fake } = renderSection(inspection([]));
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.prepare') }));
    const dialog = await screen.findByRole('dialog', { name: t('reset.confirmTitle') });
    fireEvent.click(within(dialog).getByRole('button', { name: t('reset.confirm') }));
    await screen.findByText(t('completed'));
    expect(fake.applyMaintenance).toHaveBeenCalledWith('preview_reset_0123', 'd'.repeat(64), expect.any(Function));
  });

  it('still prepares a reset when the card manifest cannot be loaded, and says the core stays', async () => {
    const card = CARD_MANIFEST_REGISTRY.at(-1)!;
    const { fake } = renderSection(
      { ...inspection([]), currentCard: { displayName: card.formalName, managedHandle: null, ownershipBlocked: false } },
      READY,
      { loadCardManifest: async () => { throw new Error('Registry unavailable'); }, resetSummary: { ...RESET_SUMMARY, coreRestore: false } },
    );
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.prepare') }));
    await screen.findByRole('dialog', { name: t('reset.confirmTitle') });
    expect(fake.prepareReset).toHaveBeenCalledWith('inspection_0123456789', undefined);
    expect(screen.getByText(t('reset.coreUnavailable'))).toBeInTheDocument();
  });

  it('reports nothing to reset without asking for confirmation', async () => {
    const empty = Object.fromEntries(Object.entries(RESET_SUMMARY).map(([key, value]) => [key, typeof value === 'number' ? 0 : value]));
    renderSection(inspection([]), READY, { resetSummary: empty as WorkshopTavernResetSummaryV1 });
    openView('view.reset');
    fireEvent.click(await screen.findByRole('button', { name: t('reset.prepare') }));
    await screen.findByText(t('reset.noneTitle'));
    expect(screen.queryByRole('dialog', { name: t('reset.confirmTitle') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('reset.dismiss') }));
    expect(screen.getByRole('button', { name: t('reset.prepare') })).toBeEnabled();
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

  it('hands deletion of the card’s own installation to Local Preview instead of deleting its worldbook', async () => {
    const current = record('managed_0123', { actions: ['delete'] });
    const { fake, onNavigateToPreview } = renderSection(inspection([current], current.handle));
    await screen.findByText(worldbook('managed_0123'));
    openView('view.doctor');
    fireEvent.click(screen.getByText(t('doctor.deleteTitle')));
    fireEvent.click(screen.getByRole('button', { name: t('doctor.deleteLabel', { name: worldbook('managed_0123') }) }));

    expect(onNavigateToPreview).toHaveBeenCalledOnce();
    expect(takeWorkshopInstallationDeletionHandoff()).toEqual({
      worldbookName: worldbook('managed_0123'),
      bridgeReleaseId: 'release-1',
      bridgeGeneration: 3,
    });
    expect(fake.prepareMaintenance).not.toHaveBeenCalled();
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
      bridgeReleaseId: 'release-1',
      bridgeGeneration: 3,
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
      // The copy button's name belongs to @daoyuan/ui's diagnostics catalog, which the package keeps private.
      await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: 'Copy error' })); });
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
      expect(within(alert).getByRole('button', { name: 'Copy error' })).toBeEnabled();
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
