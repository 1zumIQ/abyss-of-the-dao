/** @vitest-environment jsdom */

import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  takeWorkshopMigrationHandoff,
} from '@daoyuan/previewer/workshop/client/migration-handoff';
import type {
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernMutationTerminal,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';

import { createWorkshopTavernMaintenanceStore } from './maintenance-store';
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

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: vi.fn(() => null),
}));

function record(
  handle: string,
  overrides: Partial<WorkshopTavernInstallationRecordV1> = {},
): WorkshopTavernInstallationRecordV1 {
  return {
    handle,
    worldbookName: `DaoYuan Workshop · ${handle}`,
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

function renderSection(
  current: WorkshopTavernInstallationInspectionV1,
  bridgeState: WorkshopTavernBridgeState = READY,
) {
  const terminals = new Set<(terminal: WorkshopTavernMutationTerminal) => void>();
  const fake = {
    getSnapshot: () => bridgeState,
    subscribe: () => () => undefined,
    subscribeMutationTerminals: (listener: (terminal: WorkshopTavernMutationTerminal) => void) => {
      terminals.add(listener);
      return () => terminals.delete(listener);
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
    applyMaintenance: vi.fn(async (previewId: string) => ({ previewId, inspection: current })),
  };
  const store = createWorkshopTavernMaintenanceStore(fake as unknown as WorkshopTavernBridgeClient);
  const onNavigateToPreview = vi.fn();
  render(<TavernMigrationSection onNavigateToPreview={onNavigateToPreview} store={store} />);
  return { fake, onNavigateToPreview };
}

describe('Settings › Migration section', () => {
  it('asks for a script update when the host cannot maintain installations', () => {
    const { fake } = renderSection(inspection([]), { ...READY, installationMaintenance: undefined });
    expect(screen.getByText('Update the DaoYuan Tavern script')).toBeInTheDocument();
    expect(fake.inspectInstallations).not.toHaveBeenCalled();
  });

  it('lists installations with status, owner, the current card and their packages', async () => {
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
    renderSection({
      ...inspection([record('bound_012345'), other, unreadable], 'bound_012345'),
      coverage: { worldbooksComplete: false, omittedWorldbookCount: 2, characterLinks: 'current-card' },
    });

    const items = await screen.findAllByRole('listitem', { name: undefined });
    const bound = items.find((item) => item.textContent?.includes('bound_012345'))!;
    expect(within(bound).getByText('Connected')).toBeInTheDocument();
    expect(within(bound).getByText('This card')).toBeInTheDocument();
    expect(within(bound).getByText('Owner: this card (Alice)')).toBeInTheDocument();
    expect(within(bound).getByRole('list', { name: 'Extensions' })).toHaveTextContent('One 1.0.0');
    expect(screen.getByText('Owner: Bob')).toBeInTheDocument();
    expect(screen.getByText('Unreadable')).toBeInTheDocument();
    expect(screen.getByText('This worldbook could not be read.')).toBeInTheDocument();
    expect(screen.getByText(/2 Workshop worldbooks could not be listed/)).toBeInTheDocument();
    expect(screen.getByText(/Other characters’ links could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Installations' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps one of several candidates with a complete repair set and confirms its summary', async () => {
    const linked = record('linked_01234', { status: 'ambiguous', reasons: ['multiple-candidates'], actions: ['detach'] });
    const unlinked = record('unlinked_012', {
      status: 'ambiguous',
      reasons: ['unbound', 'multiple-candidates'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach'],
    });
    const { fake } = renderSection(inspection([linked, unlinked]));
    await screen.findByText('DaoYuan Workshop · linked_01234');

    fireEvent.click(screen.getByRole('button', { name: 'Repair' }));
    expect(screen.getByText(/The others are released: their claim is removed, ledger and entries kept./))
      .toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep DaoYuan Workshop · unlinked_012' }));
    });

    expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
      { op: 'detach', handle: 'linked_01234' },
      { op: 'bind', handle: 'unlinked_012' },
    ]);
    const dialog = await screen.findByRole('dialog', { name: 'Apply this repair?' });
    expect(dialog).toHaveTextContent('link 1, release 1');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply repair' }));
    });
    expect(fake.applyMaintenance).toHaveBeenCalledWith('preview_0123456789', 'c'.repeat(64), expect.any(Function));
    expect(await screen.findByText(/Repair completed/)).toBeInTheDocument();
  });

  it('confirms a deletion as irreversible and warns about undetectable primary use', async () => {
    const released = record('detached_012', {
      status: 'detached',
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['delete'],
    });
    const { fake } = renderSection(inspection([released]));
    await screen.findByText('DaoYuan Workshop · detached_012');
    fireEvent.click(screen.getByRole('button', { name: 'Repair' }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete DaoYuan Workshop · detached_012' }));
    });

    expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
      { op: 'delete', handle: 'detached_012' },
    ]);
    const dialog = await screen.findByRole('dialog', { name: 'Delete Workshop worldbook' });
    expect(dialog).toHaveTextContent('cannot be restored');
    expect(dialog).toHaveTextContent('cannot detect other characters that use it as their primary worldbook');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(fake.applyMaintenance).not.toHaveBeenCalled();
  });

  it('hands a source’s manual packages to Local Preview', async () => {
    const source = record('source_01234', {
      owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
      actions: ['migration-source'],
    });
    const { onNavigateToPreview } = renderSection(inspection([source]));
    await screen.findByText('DaoYuan Workshop · source_01234');
    fireEvent.click(screen.getByRole('button', { name: 'Migrate' }));

    expect(screen.getByRole('button', { name: 'Review in local preview' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Bob/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Review in local preview' }));

    expect(onNavigateToPreview).toHaveBeenCalledOnce();
    expect(takeWorkshopMigrationHandoff()).toEqual({
      sourceLabel: 'Bob',
      packages: [{ packageId: 'mod:pub.one', displayName: 'One' }],
      bridgeReleaseId: 'release-1',
      bridgeGeneration: 3,
    });
  });

  it('blocks migration while the current card already has an installation', async () => {
    renderSection(inspection([record('bound_012345')], 'bound_012345'));
    await screen.findByText('DaoYuan Workshop · bound_012345');
    fireEvent.click(screen.getByRole('button', { name: 'Migrate' }));
    expect(screen.getByText(/already has a Workshop installation/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});
