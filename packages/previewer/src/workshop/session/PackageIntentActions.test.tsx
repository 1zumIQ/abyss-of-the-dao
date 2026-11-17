/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PackageIntentItem } from './PackageIntentActions';

import type {
  WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
} from './PackageIntentActions';

import { ToastProvider } from '@daoyuan/ui/toast';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const mockedPreview = vi.hoisted(() => ({
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock('./WorkshopPreviewSession', () => ({
  useWorkshopPreviewPackage: (packageId: string) => {
    const value = mockedPreview.value as {
      commandState: {
        lastIntent: unknown | null;
        status: 'idle' | 'pending' | 'failed';
        successToken: number;
      };
      selection: WorkshopPreviewPackageSelection;
    };
    return {
      command: {
        execute: (intent: unknown) => mockedPreview.setPackageIntent(
          packageId,
          intent,
        ),
        retry: () => value.commandState.lastIntent === null
          ? Promise.resolve(false)
          : mockedPreview.setPackageIntent(
            packageId,
            value.commandState.lastIntent,
          ),
        state: value.commandState,
      },
      selection: value.selection,
    };
  },
}));

const failurePresentation = { title: 'Directory unavailable fixture', description: 'Directory content could not be verified fixture' };

const packageId = 'dlc:daoyuan.actions';
const item: PackageIntentItem = {
  packageId,
  latestRelease: {
    version: '3.0.0',
    displayName: 'Actions Fixture',
  },
  recentAvailableVersions: ['3.0.0', '2.0.0', '1.0.0'],
};

const exactReleaseProps = {
  packageId,
  version: '2.0.0',
  availability: 'available' as const,
  interactive: true,
};

function packageSelection(overrides: Readonly<{
  actual?: string | null;
  actualMember?: boolean;
  proposed?: string | null;
  proposedMember?: boolean;
  hardPinned?: boolean;
  intent?: WorkshopPreviewPackageSelection['intent'];
  unsupportedCard?: boolean;
}> = {}): WorkshopPreviewPackageSelection {
  const actual = overrides.actual ?? null;
  const proposed = overrides.proposed ?? null;
  const actualMember = overrides.actualMember ?? (actual !== null);
  const proposedMember = overrides.proposedMember ?? (proposed !== null);
  return Object.freeze({
    actualVersion: actualMember ? actual : null,
    proposedVersion: proposedMember ? proposed : null,
    actual: actualMember,
    proposed: proposedMember,
    hardPinned: overrides.hardPinned ?? false,
    intent: overrides.intent ?? null,
    unsupportedCard: overrides.unsupportedCard ?? false,
  });
}

/** Real card composition: actions and meaningful status below them share command state. */
function DirectoryCard({ interactive }: Readonly<{ interactive: boolean }>) {
  return (
    <>
      <DirectoryPackageIntentStatus item={item} />
      <DirectoryPackageIntentAction item={item} interactive={interactive} />
    </>
  );
}

describe('consumer package intent actions', () => {
  beforeEach(() => {
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedPreview.value = {
      commandState: {
        lastIntent: null,
        status: 'idle',
        successToken: 0,
      },
      selection: packageSelection(),
    };
  });

  it.each([false, true])('offers an explicit update for an older installed version (pinned: %s)', async (hardPinned) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposed: '1.0.0',
        hardPinned,
        intent: hardPinned ? { operation: 'pin', version: '1.0.0' } : null,
      }),
    };
    renderWithNotices(<DirectoryCard interactive />);

    expect(screen.queryByTitle(/^Pinned;/i) !== null).toBe(hardPinned);

    expect(screen.getByRole('status')).toHaveAccessibleName(/Installed v1\.0\.0/);
    const update = screen.getByRole('button', { name: "Update" });
    expect(update).toBeEnabled();
    // The card keeps one install control; uninstalling stays on the package page and in Local Preview.
    expect(screen.queryByRole('button', { name: "Uninstall" })).not.toBeInTheDocument();
    if (hardPinned) expect(screen.getByRole('button', { name: "Unpin" })).toBeEnabled();
    fireEvent.click(update);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '3.0.0' },
    ));
  });

  it.each([
    { actual: '3.0.0', proposed: '3.0.0' },
    { actual: '10.0.0', proposed: '10.0.0' },
    { actual: '1.0.0', proposed: '2.0.0' },
    { actual: '1.0.0', proposedMember: false },
    { actualMember: true, proposedMember: true },
    { proposed: '1.0.0' },
  ])('does not offer an update for a non-upgradable selection: %j', (selection) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.queryByRole('button', { name: /Update/i })).not.toBeInTheDocument();
  });

  it.each(['pending', 'unsupported', 'read-only'])('disables updates while %s', (gate) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      commandState: {
        lastIntent: null,
        status: gate === 'pending' ? 'pending' : 'idle',
        successToken: 0,
      },
      selection: packageSelection({
        actual: '1.0.0', proposed: '1.0.0', unsupportedCard: gate === 'unsupported',
      }),
    };
    renderWithNotices(<DirectoryCard interactive={gate !== 'read-only'} />);
    expect(screen.getByRole('button', { name: "Update" })).toBeDisabled();
  });

  it('keeps directory + unlocked and exact pin paths separate', async () => {
    renderWithNotices(<DirectoryCard interactive />);

    fireEvent.click(screen.getByRole('button', { name: "Install" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    ));
    fireEvent.change(screen.getByLabelText("Pin Actions Fixture version"), {
      target: { value: '2.0.0' },
    });
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    ));
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it.each([
    [{ proposed: '3.0.0', intent: { operation: 'add-unlocked', version: null } }, "Cancel installation", 'clear', 'Will install'],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, "Cancel", 'clear', 'Will install'],
    [{ actual: '3.0.0', proposedMember: false, intent: { operation: 'remove', version: null } }, "Undo uninstall", 'clear', "will uninstall"],
  ] as const)('runs the directory %s action: %s', async (selection, label, operation, status) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveAccessibleName(new RegExp(status));
    const action = screen.getByRole('button', { name: label });
    expect(screen.getByRole('group', { name: "Actions Fixture installation plan" }))
      .toContainElement(action);
    if (label === "Undo uninstall") {
      expect(screen.queryByRole('button', { name: /^(Cancel|Uninstall)$/ })).not.toBeInTheDocument();
    }
    fireEvent.click(action);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId, { operation },
    ));
  });

  it('keeps a plain Install for the card hover, and every other action always shown', () => {
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('button', { name: "Install" })).toHaveAttribute('data-reveal-on-hover', 'true');
  });

  it('shows a planned install\'s Cancel installation without waiting for hover', () => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection({ proposed: '3.0.0', intent: { operation: 'add-unlocked', version: null } }) };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('button', { name: "Cancel installation" })).not.toHaveAttribute('data-reveal-on-hover');
  });

  it('marks an installed work instead of offering uninstall on the card', () => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }) };
    const { container } = renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveAccessibleName(/Installed/);
    expect(container.querySelector('.c-pub-card-installed')).toHaveTextContent("Installed");
    expect(screen.queryByRole('button', { name: "Uninstall" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Installed" })).not.toBeInTheDocument();
  });

  it.each([
    [{}, "Install", { operation: 'pin', version: '2.0.0' }],
    [{ actual: '1.0.0', proposed: '1.0.0' }, "Switch version", { operation: 'pin', version: '2.0.0' }],
    [{ actual: '2.0.0', proposed: '2.0.0' }, "Pin this version", { operation: 'pin', version: '2.0.0' }],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, "Unpin", { operation: 'add-unlocked' }],
    [{ actual: '2.0.0', proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, "Unpin", { operation: 'clear' }],
  ] as const)('runs the exact-release %s action: %s', async (selection, label, intent) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<ExactReleaseIntentActions {...exactReleaseProps} />);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(packageId, intent));
  });

  it('retains the installed exact release without creating a hard pin', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '2.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    const view = renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/will uninstall/i);
    fireEvent.click(screen.getByRole('button', { name: "Undo uninstall" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
    expect(mockedPreview.setPackageIntent).not.toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    );

    view.rerender(
      <ExactReleaseIntentActions {...exactReleaseProps} version="3.0.0" />,
    );
    expect(screen.getByRole('button', { name: "Undo uninstall" })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: "Switch version" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'pin', version: '3.0.0' },
    ));
  });

  it('cancels a planned install from the exact release page', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        proposed: '2.0.0',
        intent: { operation: 'pin', version: '2.0.0' },
      }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent("Will install v2.0.0");
    fireEvent.click(screen.getByRole('button', { name: "Cancel installation" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('keeps yanked releases readonly except for uninstalling an actual install', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: "Uninstall" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'remove' },
    ));
  });

  it('retains a removed actual release even after it is yanked', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/will uninstall/i);
    fireEvent.click(screen.getByRole('button', { name: "Undo uninstall" }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('offers no action for an uninstalled yanked release', () => {
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('blocks unsupported-card candidates while keeping actual removal available', () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposed: '1.0.0',
        unsupportedCard: true,
      }),
    };
    const view = renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );
    expect(screen.getByRole('button', { name: "Switch version" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Uninstall" })).toBeEnabled();
    expect(screen.getByText(/This card version can't install extensions/))
      .toBeInTheDocument();

    view.rerender(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );
    expect(screen.getByRole('button', { name: "Uninstall" })).toBeEnabled();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('keeps installation information in status text and reserves buttons for actions', () => {
    const view = renderWithNotices(<DirectoryCard interactive />);

    // The enabled install action already conveys uninstalled state; omit a redundant status row.
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Install" })).toBeEnabled();

    // Status displays the installed version; buttons contain only executable actions.
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveTextContent("Installed");
    expect(screen.queryByRole('button', { name: "Installed" })).not.toBeInTheDocument();

    // Composite switch/uninstall plans need their complete status beyond the button label.
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '2.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status'))
      .toHaveAccessibleName("Installed v2.0.0, will switch to v3.0.0");
  });

  it('marks an installed older release as updatable, matching the Update action', () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
    };
    const view = renderWithNotices(<DirectoryCard interactive />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent("Update available");
    expect(status).toHaveAccessibleName(/Installed v1\.0\.0/);
    expect(screen.getByRole('button', { name: "Update" })).toBeEnabled();

    // A planned switch is pending, not updatable, even though a newer release exists.
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '1.0.0', proposed: '2.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveTextContent("Pending switch");
    expect(screen.getByRole('status')).not.toHaveTextContent("Update available");

    // The latest release installed is simply installed.
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveTextContent("Installed");
    expect(screen.getByRole('status')).not.toHaveTextContent("Update available");
  });

  it('keeps unavailable feedback and share focusable but inert', () => {
    renderWithNotices(<DirectoryCard interactive />);

    for (const [name, hint] of [["Feedback", "Feedback unavailable"], ["Share", "Sharing unavailable"]] as const) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(hint);
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button);
    }
    expect(mockedPreview.setPackageIntent).not.toHaveBeenCalled();
  });

  it("shows only the unsupported-card note without the redundant not-installed prefix", () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ unsupportedCard: true }),
    };
    renderWithNotices(<DirectoryCard interactive />);

    const status = screen.getByRole('status');
    expect(status)
      .toHaveAccessibleName("This card version can't install extensions");
    expect(status).not.toHaveTextContent("Not installed");
    expect(screen.getByRole('button', { name: "Install" })).toBeDisabled();
  });

  it.each(['available', 'yanked'] as const)(
    'keeps the %s release status while its action is busy',
    (availability) => {
      mockedPreview.value = {
        ...mockedPreview.value,
        selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
        commandState: {
          lastIntent: { operation: 'remove' },
          status: 'pending',
          successToken: 0,
        },
      };
      renderWithNotices(
        <ExactReleaseIntentActions {...exactReleaseProps} availability={availability} />,
      );

      const action = screen.getByRole('button', {
        name: availability === 'available' ? "Switch version" : "Uninstall",
      });
      expect(action).toBeDisabled();
      expect(action).toHaveAttribute('aria-busy', 'true');
      expect(action).toHaveAccessibleDescription("Updating plan");
      expect(screen.getByRole('status')).toHaveTextContent("Installed");
      expect(screen.getByRole('status')).not.toHaveTextContent("Updating");
    },
  );

  it('explains an expired readonly snapshot without offering a retry command', () => {
    const onRetry = vi.fn();
    renderWithNotices(
      <PackageIntentRegistryStatus
        failurePresentation={failurePresentation}
        interactive={false}
        onRetry={onRetry}
        status="ready"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/expired/i);
    expect(alert).toHaveTextContent(/Refresh to adjust/i);
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  });

  it('describes ordinary registry loading without asking to enable JavaScript', () => {
    renderWithNotices(
      <PackageIntentRegistryStatus
        failurePresentation={failurePresentation}
        interactive={false}
        onRetry={vi.fn()}
        status="loading"
      />,
    );

    const status = screen.getByRole('dialog');
    expect(status).toHaveTextContent("Loading");
    expect(status).not.toHaveTextContent('JavaScript');
  });

  it('dismisses loading manually or automatically without hiding subsequent failures', () => {
    vi.useFakeTimers();
    try {
      const props = { failurePresentation, interactive: false, onRetry: vi.fn() };
      const view = renderWithNotices(<PackageIntentRegistryStatus {...props} status="loading" />);
      fireEvent.click(within(screen.getByRole('dialog')).getByLabelText("Close"));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} status="failed" />);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} status="loading" />);
      act(() => { vi.advanceTimersByTime(6500); });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} interactive status="ready" />);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('offers JavaScript guidance in the server-rendered noscript fallback', () => {
    const markup = renderToStaticMarkup(
      <PackageIntentRegistryStatus
        failurePresentation={failurePresentation}
        interactive={false}
        onRetry={vi.fn()}
        status="loading"
      />,
    );
    const document = new DOMParser().parseFromString(`<html><body>${markup}</body></html>`, 'text/html');
    const guidance = within(document.body).getByText(/Enable JavaScript/u);

    expect(guidance.closest('noscript')).not.toBeNull();
  });

  it('keeps a dismissed directory failure quiet across callback changes until a retry or new failure', () => {
    const props = { failurePresentation, failureId: 'failure-one', interactive: false, onRetry: vi.fn() };
    const view = renderWithNotices(<PackageIntentRegistryStatus {...props} status="failed" />);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText('Close'));
    view.rerender(<PackageIntentRegistryStatus {...props} onRetry={vi.fn()} status="failed" />);
    expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument();
    view.rerender(<PackageIntentRegistryStatus {...props} failureId="failure-two" status="failed" />);
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent(failurePresentation.title);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText('Close'));
    view.rerender(<PackageIntentRegistryStatus {...props} failureId="failure-two" status="loading" />);
    view.rerender(<PackageIntentRegistryStatus {...props} failureId="failure-two" status="failed" />);
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveTextContent(failurePresentation.title);
  });

  it('keeps a classified integrity failure and offers retry and copy actions', () => {
    const onRetry = vi.fn();
    renderWithNotices(
      <PackageIntentRegistryStatus
        failurePresentation={failurePresentation}
        failureId="e34c4d4a-44fe-4396-b124-946c000d6f26"
        interactive={false}
        onRetry={onRetry}
        status="failed"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/could not be verified/i);
    expect(alert).toHaveTextContent("Installation adjustments paused");
    expect(screen.getByRole('button', { name: "Copy error", hidden: true })).toBeEnabled();
    const retry = screen.getByRole('button', { name: "Retry", hidden: true });
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([
    [{ operation: 'add-unlocked', version: null }, /version selected automatically/i],
    [{ operation: 'pin', version: '2.0.0' }, /version unconfirmed/i],
  ] as const)('keeps an unresolved %s proposal visible without inventing a version', (intent, label) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ proposedMember: true, intent }),
    };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveAccessibleName(label);
    expect(screen.queryByRole('button', { name: "Install" })).not.toBeInTheDocument();
  });
});
