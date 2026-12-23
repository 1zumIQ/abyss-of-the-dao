/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { LocalPreviewPackageSelectionViewModelV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewWorkerViewState } from '@daoyuan/previewer/worker/protocol';
import { testRegistryFailurePresenter } from '../../../testing/registry-presentation';

import { packageInstallMessages } from './package-install-messages';
import type { PackageIntentItem } from './PackageIntentActions';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from './PackageIntentActions';
import {
  WorkshopPreviewSessionBoundary,
  useWorkshopPreviewClient,
} from './WorkshopPreviewSession';

const t = (key: keyof typeof packageInstallMessages.en, parameters?: MessageParameters) => (
  translate(packageInstallMessages, 'en', key, parameters)
);

const close = translate(uiMessages, 'en', 'close');
// The copy button's catalog is private to @daoyuan/ui's diagnostics component.
const copyError = 'Copy diagnostics';

const failurePresentation = { title: 'Directory unavailable fixture', description: 'Directory content could not be verified fixture' };

const packageId = 'dlc:daoyuan.actions';
const displayName = 'Actions Fixture';
const item: PackageIntentItem = {
  packageId,
  latestRelease: { version: '3.0.0', displayName },
  recentAvailableVersions: ['3.0.0', '2.0.0', '1.0.0'],
};

const exactReleaseProps = {
  packageId,
  version: '2.0.0',
  availability: 'available' as const,
  interactive: true,
};

type SelectionFixture = Readonly<{
  actual?: string | null;
  actualMember?: boolean;
  proposed?: string | null;
  proposedMember?: boolean;
  hardPinned?: boolean;
  intent?: LocalPreviewPackageSelectionViewModelV1['intent'];
  unsupportedCard?: boolean;
  compatibleUpdate?: string | null;
}>;

type SessionPort = Awaited<ReturnType<ComponentProps<typeof WorkshopPreviewSessionBoundary>['createSession']>>;

/** The Worker's view of the card: one package selection, as the session projects it. */
function viewState(fixture: SelectionFixture): WorkshopPreviewWorkerViewState {
  const actual = fixture.actual ?? null;
  const proposed = fixture.proposed ?? null;
  const actualMember = fixture.actualMember ?? (actual !== null);
  const proposedMember = fixture.proposedMember ?? (proposed !== null);
  const empty = createEmptyLocalPreviewProjectionV1();
  const selected = actualMember || proposedMember || fixture.intent != null;
  return {
    analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
    readOnly: false,
    card: fixture.compatibleUpdate !== undefined ? { status: 'exact', coreVersion: '5.6.0' } : fixture.unsupportedCard ? { status: 'unsupported-card', coreVersion: '5.3.0' } : null,
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: {
      ...empty,
      graph: { ...empty.graph, nodes: fixture.compatibleUpdate === undefined ? [] : [
        { ownerId: packageId, availableUpdateVersion: fixture.compatibleUpdate },
      ] },
      packages: selected ? [{
        packageId,
        actualVersion: actualMember ? actual : null,
        proposedVersion: proposedMember ? proposed : null,
        actual: actualMember,
        proposed: proposedMember,
        hardPinned: fixture.hardPinned ?? false,
        intent: fixture.intent ?? null,
      }] : [],
    },
  } as WorkshopPreviewWorkerViewState;
}

/** An in-memory stand-in for the Worker-backed session: it holds one view state and records intents. */
function createSessionFake(fixture: SelectionFixture, options: Readonly<{ pendingIntents?: boolean }> = {}) {
  const state = viewState(fixture);
  const setPackageIntent = vi.fn<SessionPort['setPackageIntent']>(() => (
    options.pendingIntents
      ? new Promise<never>(() => undefined)
      : Promise.resolve(state)
  ));
  const unused = async (): Promise<never> => {
    throw new Error('Not used by package intent actions');
  };
  const port: SessionPort = {
    getSnapshot: () => state,
    getRevision: () => 1,
    hasRegistrySnapshot: () => true,
    subscribe: () => () => undefined,
    connect: () => () => undefined,
    dispose: () => undefined,
    start: async () => state,
    importCardFile: async () => state,
    importTavernSnapshot: async () => state,
    setPackageIntent,
    setPackageIntents: async () => state,
    repair: async () => state,
    undo: async () => state,
    resetChanges: async () => state,
    applyDirectSwitch: async () => state,
    applyPackageContent: async () => state,
    restoreReplacementTargets: async () => state,
    createTavernApplyPlan: unused,
    loadLocalPreviewNodeDetail: unused,
    loadLocalPreviewEntryContent: unused,
    loadLocalPreviewReplacementBody: unused,
    loadLocalPreviewRestoreChanges: unused,
  };
  return { port, setPackageIntent };
}

/** Pages start the session once mounted; the actions then read its package selection. */
function StartSession() {
  const { actions } = useWorkshopPreviewClient();
  useEffect(() => {
    void actions.start();
  }, [actions]);
  return null;
}

/** Real card composition: actions and meaningful status below them share command state. */
function DirectoryCard({ interactive = true }: Readonly<{ interactive?: boolean }>) {
  return (
    <>
      <DirectoryPackageIntentStatus item={item} />
      <DirectoryPackageIntentAction item={item} interactive={interactive} />
    </>
  );
}

async function renderInSession(
  ui: ReactNode,
  fixture: SelectionFixture = {},
  options: Readonly<{ pendingIntents?: boolean }> = {},
) {
  const session = createSessionFake(fixture, options);
  await act(async () => {
    render(
      <ToastProvider>
        <WorkshopPreviewSessionBoundary
          reportingAvailable={false}
          presentRegistryFailure={testRegistryFailurePresenter}
          artifactAuthorization={{ require: vi.fn(), fetchCapability: vi.fn() }}
          createSession={() => session.port}
        >
          <StartSession />
          {ui}
        </WorkshopPreviewSessionBoundary>
      </ToastProvider>,
    );
  });
  return { setPackageIntent: session.setPackageIntent };
}

const installedOlder = { actual: '1.0.0', proposed: '1.0.0' } as const;
const installedLatest = { actual: '3.0.0', proposed: '3.0.0' } as const;

describe('directory card actions', () => {
  it('moves the favorite into More when the primary button grows and restores it when space returns', async ({ onTestFinished }) => {
    // jsdom has no layout. Supply the row and icon widths and deliver the button resize.
    const observers = new Map<Element, () => void>();
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly callback: () => void) {}
      observe(element: Element) { observers.set(element, this.callback); }
      unobserve(element: Element) { observers.delete(element); }
      disconnect() {
        for (const [element, callback] of observers) {
          if (callback === this.callback) observers.delete(element);
        }
      }
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const favorite = <button type="button" aria-pressed="false">{displayName}</button>;
    await renderInSession(<>
      <style>{`
        [role="group"] { width: 150px; column-gap: 4px; }
        button[aria-haspopup="dialog"], span:has(> button[aria-pressed]) { width: 32px; }
      `}</style>
      <DirectoryPackageIntentAction interactive item={item} favorite={favorite} />
    </>, { ...installedLatest, hardPinned: true });
    const row = within(screen.getByRole('group', { name: t('value_installation_plan', { value1: displayName }) }));
    const unpin = row.getByRole('button', { name: t('unpin') });
    const more = row.getByRole('button', { name: t('expand_additional_card_actions') });
    const star = () => row.queryByRole('button', { name: displayName });
    const sizeButton = (width: number) => act(() => {
      unpin.style.width = `${width}px`;
      observers.get(unpin)?.();
    });

    sizeButton(82);
    expect(star()).toBeEnabled();
    star()?.focus();
    sizeButton(100);
    expect(star()).toBeNull();
    expect(more).toHaveFocus();
    fireEvent.click(more);
    const menu = screen.getByRole('dialog', { name: t('additional_card_actions') });
    expect(within(menu).getByRole('button', { name: displayName })).toBeEnabled();
    fireEvent.click(more);
    sizeButton(82);
    expect(star()).toBeEnabled();
  });

  it.each([false, true])('offers an explicit update for an older installed version (pinned: %s)', async (hardPinned) => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />, {
      ...installedOlder,
      hardPinned,
      intent: hardPinned ? { operation: 'pin', version: '1.0.0' } : null,
    });

    expect(screen.queryByTitle(t('version_pinned_choose_another_version')) !== null).toBe(hardPinned);
    expect(screen.getByRole('status')).toHaveAccessibleName(new RegExp(`^${t('installed_value', { value1: 'v1.0.0' })}`, 'u'));
    // The card keeps one install control; uninstalling stays on the package page and in Local Preview.
    expect(screen.queryByRole('button', { name: t('uninstall') })).not.toBeInTheDocument();
    if (hardPinned) expect(screen.getByRole('button', { name: t('unpin') })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: t('update') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'pin', version: '3.0.0' }));
  });

  it('pins the compatible update instead of the newer directory release', async () => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />, { ...installedOlder, compatibleUpdate: '2.0.0' });
    fireEvent.click(screen.getByRole('button', { name: t('update') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'pin', version: '2.0.0' }));
  });

  it.each<SelectionFixture>([
    { ...installedOlder, compatibleUpdate: null },
    { actual: '3.0.0', proposed: '3.0.0' },
    { actual: '10.0.0', proposed: '10.0.0' },
    { actual: '1.0.0', proposed: '2.0.0' },
    { actual: '1.0.0', proposedMember: false },
    { actualMember: true, proposedMember: true },
    { proposed: '1.0.0' },
  ])('does not offer an update for a non-upgradable selection: %j', async (selection) => {
    await renderInSession(<DirectoryCard />, selection);
    expect(screen.queryByRole('button', { name: t('update') })).not.toBeInTheDocument();
  });

  it.each([
    ['unsupported', { ...installedOlder, unsupportedCard: true }, true],
    ['read-only', installedOlder, false],
  ] as const)('disables updates on an %s card', async (_gate, selection, interactive) => {
    await renderInSession(<DirectoryCard interactive={interactive} />, selection);
    expect(screen.getByRole('button', { name: t('update') })).toBeDisabled();
  });

  it('disables the update while its plan change is pending', async () => {
    await renderInSession(<DirectoryCard />, installedOlder, { pendingIntents: true });
    const update = screen.getByRole('button', { name: t('update') });
    fireEvent.click(update);
    await waitFor(() => expect(update).toBeDisabled());
    expect(screen.getByRole('group', { name: t('value_installation_plan', { value1: displayName }) }))
      .toHaveAttribute('aria-busy', 'true');
  });

  it('installs with the version chosen automatically', async () => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />);
    fireEvent.click(screen.getByRole('button', { name: t('install') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'add-unlocked' }));
  });

  it('pins the version picked from the card’s version list', async () => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />);
    const versions = screen.getByRole('combobox', { name: `${t('pin')} ${displayName} ${t('version_246')}` });
    // A prompt, then every recent version.
    expect(within(versions).getAllByRole('option')).toHaveLength(4);
    fireEvent.change(versions, { target: { value: '2.0.0' } });
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'pin', version: '2.0.0' }));
  });

  // `data-reveal-on-hover` is the stylesheet's contract: a plain Install waits for the card's hover or focus.
  it('keeps a plain Install for the card hover', async () => {
    await renderInSession(<DirectoryCard />);
    expect(screen.getByRole('button', { name: t('install') })).toHaveAttribute('data-reveal-on-hover', 'true');
  });

  it('shows a planned install’s Cancel installation without waiting for hover', async () => {
    await renderInSession(<DirectoryCard />, { proposed: '3.0.0', intent: { operation: 'add-unlocked', version: null } });
    expect(screen.getByRole('button', { name: t('cancel_installation') })).not.toHaveAttribute('data-reveal-on-hover');
  });

  it.each([
    [{ proposed: '3.0.0', intent: { operation: 'add-unlocked', version: null } }, 'cancel_installation', t('will_install_value', { value1: 'v3.0.0' })],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, 'cancel', t('will_install_value', { value1: 'v2.0.0' })],
  ] as const)('clears the planned change from the card: %j', async (selection, label, status) => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />, selection);
    expect(screen.getByRole('status')).toHaveAccessibleName(new RegExp(`^${status}`, 'u'));
    const plan = screen.getByRole('group', { name: t('value_installation_plan', { value1: displayName }) });
    fireEvent.click(within(plan).getByRole('button', { name: t(label) }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
  });

  it('clears a planned removal with Undo uninstall as the only removal action', async () => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />, {
      actual: '3.0.0', proposedMember: false, intent: { operation: 'remove', version: null },
    });
    expect(screen.getByRole('status')).toHaveAccessibleName(t('value_will_uninstall', {
      value1: t('installed_value', { value1: 'v3.0.0' }),
    }));
    expect(screen.queryByRole('button', { name: t('cancel') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('uninstall') })).not.toBeInTheDocument();
    const plan = screen.getByRole('group', { name: t('value_installation_plan', { value1: displayName }) });
    fireEvent.click(within(plan).getByRole('button', { name: t('undo_uninstall') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
  });

  it('marks an installed work instead of offering uninstall on the card', async () => {
    await renderInSession(<DirectoryCard />, installedLatest);
    // The plan row repeats the status as a quiet mark, not as a control.
    const plan = screen.getByRole('group', { name: t('value_installation_plan', { value1: displayName }) });
    expect(within(plan).getByText(t('installed'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('uninstall') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('installed') })).not.toBeInTheDocument();
  });

  it('keeps unavailable feedback and share focusable but inert', async () => {
    const { setPackageIntent } = await renderInSession(<DirectoryCard />);
    for (const [name, hint] of [[t('feedback'), t('feedback_is_not_available_yet')], [t('share'), t('sharing_is_not_available_yet')]] as const) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(hint);
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button);
    }
    expect(setPackageIntent).not.toHaveBeenCalled();
  });
});

describe('directory card status', () => {
  it('omits the status row while the enabled Install says the work is not installed', async () => {
    await renderInSession(<DirectoryCard />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('install') })).toBeEnabled();
  });

  it.each([
    ['an installed older release', installedOlder, t('update_available'), `${t('installed_value', { value1: 'v1.0.0' })}, ${t('update_available_vvalue', { value1: '3.0.0' })}`],
    ['a planned switch', { actual: '1.0.0', proposed: '2.0.0' }, t('pending_switch'), t('value_will_switch_to_value', { value1: t('installed_value', { value1: 'v1.0.0' }), value2: 'v2.0.0' })],
    ['the latest release installed', installedLatest, t('installed'), t('installed_value', { value1: 'v3.0.0' })],
  ] as const)('labels %s and names its versions in full', async (_case, selection, label, name) => {
    await renderInSession(<DirectoryCard />, selection);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(label);
    expect(status).toHaveAccessibleName(name);
  });

  it('shows only the unsupported-card note without the redundant not-installed prefix', async () => {
    await renderInSession(<DirectoryCard />, { unsupportedCard: true });
    const status = screen.getByRole('status');
    expect(status).toHaveAccessibleName(t('this_character_card_version_does_not_support_installing_extensions'));
    expect(status).not.toHaveTextContent(t('not_installed'));
    expect(screen.getByRole('button', { name: t('install') })).toBeDisabled();
  });

  it.each([
    [{ operation: 'add-unlocked', version: null }, 'will_install_version_selected_automatically'],
    [{ operation: 'pin', version: '2.0.0' }, 'will_install_version_unconfirmed'],
  ] as const)('keeps an unresolved %j proposal visible without inventing a version', async (intent, label) => {
    await renderInSession(<DirectoryCard />, { proposedMember: true, intent });
    expect(screen.getByRole('status')).toHaveAccessibleName(t(label));
    expect(screen.queryByRole('button', { name: t('install') })).not.toBeInTheDocument();
  });
});

describe('exact release actions', () => {
  it('names the compatible release when updating from the package landing page', async () => {
    const { setPackageIntent } = await renderInSession(<ExactReleaseIntentActions {...exactReleaseProps} latest version="3.0.0" />,
      { ...installedOlder, compatibleUpdate: '2.0.0' });
    fireEvent.click(screen.getByRole('button', { name: t('update_to_version', { version: '2.0.0' }) }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'pin', version: '2.0.0' }));
  });

  it.each([
    [{}, 'install', { operation: 'pin', version: '2.0.0' }],
    [{ actual: '1.0.0', proposed: '1.0.0' }, 'switch_version', { operation: 'pin', version: '2.0.0' }],
    [{ actual: '2.0.0', proposed: '2.0.0' }, 'pin_this_version', { operation: 'pin', version: '2.0.0' }],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, 'unpin', { operation: 'add-unlocked' }],
    [{ actual: '2.0.0', proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, 'unpin', { operation: 'clear' }],
  ] as const)('runs the exact-release action for %j: %s', async (selection, label, intent) => {
    const { setPackageIntent } = await renderInSession(<ExactReleaseIntentActions {...exactReleaseProps} />, selection);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t(label) }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, intent));
  });

  const plannedRemoval = { actual: '2.0.0', proposedMember: false, intent: { operation: 'remove', version: null } } as const;

  it('retains the installed exact release without creating a hard pin', async () => {
    const { setPackageIntent } = await renderInSession(<ExactReleaseIntentActions {...exactReleaseProps} />, plannedRemoval);
    expect(screen.getByRole('status')).toHaveTextContent(t('value_will_uninstall', { value1: t('installed_value', { value1: 'v2.0.0' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('undo_uninstall') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
    expect(setPackageIntent).not.toHaveBeenCalledWith(packageId, { operation: 'pin', version: '2.0.0' });
  });

  it('offers a switch next to Undo uninstall on another release of a removed package', async () => {
    const { setPackageIntent } = await renderInSession(<ExactReleaseIntentActions {...exactReleaseProps} version="3.0.0" />, plannedRemoval);
    expect(screen.getByRole('button', { name: t('undo_uninstall') })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: t('switch_version') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(packageId, { operation: 'pin', version: '3.0.0' }));
  });

  it('cancels a planned install from the exact release page', async () => {
    const { setPackageIntent } = await renderInSession(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
      { proposed: '2.0.0', intent: { operation: 'pin', version: '2.0.0' } },
    );
    expect(screen.getByRole('status')).toHaveTextContent(t('will_install_value', { value1: 'v2.0.0' }));
    fireEvent.click(screen.getByRole('button', { name: t('cancel_installation') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
  });

  it('keeps yanked releases readonly except for uninstalling an actual install', async () => {
    const { setPackageIntent } = await renderInSession(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
      installedOlder,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: t('uninstall') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'remove' }));
  });

  it('retains a removed actual release even after it is yanked', async () => {
    const { setPackageIntent } = await renderInSession(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
      { actual: '1.0.0', proposedMember: false, intent: { operation: 'remove', version: null } },
    );
    expect(screen.getByRole('status')).toHaveTextContent(t('value_will_uninstall', { value1: t('installed_value', { value1: 'v1.0.0' }) }));
    fireEvent.click(screen.getByRole('button', { name: t('undo_uninstall') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
  });

  it('offers no action for an uninstalled yanked release', async () => {
    await renderInSession(<ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['available', '2.0.0', ['switch_version', 'uninstall']],
    ['yanked', '1.0.0', ['uninstall']],
  ] as const)('blocks unsupported-card candidates on an %s release while keeping removal', async (availability, version, labels) => {
    await renderInSession(
      <ExactReleaseIntentActions {...exactReleaseProps} version={version} availability={availability} />,
      { ...installedOlder, unsupportedCard: true },
    );
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(labels.map((label) => t(label)));
    expect(screen.getByRole('button', { name: t('uninstall') })).toBeEnabled();
    if (availability === 'available') expect(screen.getByRole('button', { name: t('switch_version') })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(t('this_character_card_version_does_not_support_installing_extensions'));
  });

  it.each([
    ['available', 'switch_version'],
    ['yanked', 'uninstall'],
  ] as const)('keeps the %s release status while its action is busy', async (availability, busyLabel) => {
    await renderInSession(
      <ExactReleaseIntentActions {...exactReleaseProps} availability={availability} />,
      installedOlder,
      { pendingIntents: true },
    );
    fireEvent.click(screen.getByRole('button', { name: t('uninstall') }));

    const action = screen.getByRole('button', { name: t(busyLabel) });
    await waitFor(() => expect(action).toBeDisabled());
    expect(action).toHaveAttribute('aria-busy', 'true');
    expect(action).toHaveAccessibleDescription(t('updating_installation_plan'));
    expect(screen.getByRole('status')).toHaveTextContent(t('installed_value', { value1: 'v1.0.0' }));
    expect(screen.getByRole('status')).not.toHaveTextContent(t('updating_installation_plan'));
  });
});

describe('directory registry status', () => {
  function renderStatus(props: Partial<ComponentProps<typeof PackageIntentRegistryStatus>> = {}) {
    const all = { failurePresentation, interactive: false, onRetry: vi.fn(), status: 'ready' as const, ...props };
    const view = render(<PackageIntentRegistryStatus {...all} />, { wrapper: ToastProvider });
    return {
      ...all,
      rerender: (next: Partial<ComponentProps<typeof PackageIntentRegistryStatus>>) => (
        view.rerender(<PackageIntentRegistryStatus {...all} {...next} />)
      ),
    };
  }

  it('explains an expired readonly snapshot without offering a retry command', () => {
    renderStatus();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(t('current_directory_expired'));
    expect(alert).toHaveTextContent(t('refresh_the_page_before_adjusting_the_installation_plan'));
    expect(screen.queryByRole('button', { name: t('retry_public_directory') })).not.toBeInTheDocument();
  });

  it('describes ordinary registry loading without asking to enable JavaScript', () => {
    renderStatus({ status: 'loading' });
    const status = screen.getByRole('dialog');
    expect(status).toHaveTextContent(t('loading_public_directory'));
    expect(screen.queryByText(t('enable_javascript_to_check_and_adjust_installation_plans'))).not.toBeInTheDocument();
  });

  it('asks to enable JavaScript only where scripts do not run', () => {
    const markup = renderToStaticMarkup(
      <PackageIntentRegistryStatus failurePresentation={failurePresentation} interactive={false} onRetry={vi.fn()} status="loading" />,
    );
    // DOMParser parses with scripting off, as a browser without JavaScript does.
    const page = new DOMParser().parseFromString(`<html><body>${markup}</body></html>`, 'text/html');
    // The parsed page is another document, so the match itself is the assertion.
    expect(within(page.body).getByText(t('enable_javascript_to_check_and_adjust_installation_plans'))).toBeTruthy();
  });

  it('closes loading feedback by hand, and still shows a later failure', () => {
    const view = renderStatus({ status: 'loading' });
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText(close));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender({ status: 'failed' });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('closes loading feedback on its own, and hides nothing once the directory is ready', () => {
    // The toast's own expiry runs on Base UI's Toast timer (`@base-ui/react/toast`, behind
    // `@daoyuan/ui/toast`), which reads the realm's timers; nothing here takes a runner.
    vi.useFakeTimers();
    try {
      const view = renderStatus({ status: 'loading' });
      act(() => { vi.advanceTimersByTime(6500); });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      view.rerender({ interactive: true, status: 'ready' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('keeps a dismissed directory failure quiet across callback changes until a retry or new failure', () => {
    const view = renderStatus({ failure: { failureId: 'failure-one' }, status: 'failed' });
    const notice = () => screen.queryByRole('alertdialog', { hidden: true });
    fireEvent.click(within(notice()!).getByLabelText(close));
    view.rerender({ onRetry: vi.fn() });
    expect(notice()).not.toBeInTheDocument();
    view.rerender({ failure: { failureId: 'failure-two' } });
    expect(notice()).toHaveTextContent(failurePresentation.title);
    fireEvent.click(within(notice()!).getByLabelText(close));
    view.rerender({ failure: { failureId: 'failure-two' }, status: 'loading' });
    view.rerender({ failure: { failureId: 'failure-two' }, status: 'failed' });
    expect(notice()).toHaveTextContent(failurePresentation.title);
  });

  it('keeps a classified failure and offers retry and the complete recorded details', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const view = renderStatus({
      failure: {
        failureId: 'e34c4d4a-44fe-4396-b124-946c000d6f26', operation: 'load_consumer_snapshot',
        stage: 'index-read', reason: 'INDEX_TRANSFER_INTERRUPTED', component: 'registry_snapshot',
      },
      status: 'failed',
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(failurePresentation.description);
    expect(alert).toHaveTextContent(t('installation_adjustments_paused'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: copyError, hidden: true })); });
    for (const line of [
      'Diagnostic ID: e34c4d4a-44fe-4396-b124-946c000d6f26', 'Operation: load_consumer_snapshot',
      'Stage: index-read', 'Reason: INDEX_TRANSFER_INTERRUPTED', 'Component: registry_snapshot',
    ]) expect(writeText.mock.calls[0]?.[0]).toContain(line);
    vi.unstubAllGlobals();
    fireEvent.click(screen.getByRole('button', { name: t('retry_public_directory'), hidden: true }));
    expect(view.onRetry).toHaveBeenCalledOnce();
  });
});

describe('unavailable release actions', () => {
  const actions = <UnavailablePackageIntentActions interactive packageId={packageId} />;

  it('retries a failed removal with the same intent', async ({ onTestFinished }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => { consoleError.mockRestore(); });
    const { setPackageIntent } = await renderInSession(actions, installedOlder);
    setPackageIntent.mockRejectedValueOnce(new Error('Removal refused'));
    fireEvent.click(screen.getByRole('button', { name: t('uninstall') }));
    fireEvent.click(await screen.findByRole('button', { name: t('retry') }));
    await waitFor(() => expect(setPackageIntent.mock.calls).toEqual([
      [packageId, { operation: 'remove' }],
      [packageId, { operation: 'remove' }],
    ]));
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('undoes a removal on an unsupported card', async () => {
    const { setPackageIntent } = await renderInSession(actions, {
      actual: '1.0.0', intent: { operation: 'remove', version: null }, unsupportedCard: true,
    });
    fireEvent.click(screen.getByRole('button', { name: t('undo_uninstall') }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(packageId, { operation: 'clear' }));
  });

  it('offers nothing for a package that is not installed', async () => {
    await renderInSession(actions);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
