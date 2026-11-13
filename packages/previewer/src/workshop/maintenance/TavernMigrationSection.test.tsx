/** @vitest-environment jsdom */

import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';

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


// The open view is remembered for the page's life; every test starts on a fresh page.
afterEach(() => forgetRememberedState());

describe('Settings › Migration section', () => {
  it('asks for a script update when the host cannot maintain installations', () => {
    const { fake } = renderSection(inspection([]), { ...READY, installationMaintenance: undefined });
    expect(screen.getByText('Update the DaoYuan Tavern script')).toBeInTheDocument();
    expect(fake.inspectInstallations).not.toHaveBeenCalled();
  });

  it('lists installations by card with status, owner and their packages', async () => {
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
      ...inspection([record('bound_012345', { diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-json-invalid' } }), other, unreadable], 'bound_012345'),
      coverage: {
        worldbooksComplete: false, omittedWorldbookCount: 2, characterLinks: 'current-card',
      },
    });

    const thisCard = await screen.findByRole('region', { name: 'This card' });
    const [bound] = within(thisCard).getAllByRole('listitem');
    expect(within(bound!).getByText('Linked')).toBeInTheDocument();
    expect(within(bound!).getByText('This card')).toBeInTheDocument();
    expect(within(bound!).getByText('DaoYuan Workshop · bound_012345')).toBeInTheDocument();
    expect(within(bound!).getByRole('list', { name: 'Extensions' })).toHaveTextContent('One1.0.0');
    const others = screen.getByRole('region', { name: 'Other Workshop worldbooks' });
    expect(within(others).getByText('Bob')).toBeInTheDocument();
    expect(within(others).getByText('Unreadable')).toBeInTheDocument();
    expect(within(others).getByText('This worldbook could not be read.')).toBeInTheDocument();
    expect(screen.getByText(/2 Workshop worldbooks could not be checked/)).toBeInTheDocument();
    expect(screen.getByText(/Other characters’ worldbook links could not be read/)).toBeInTheDocument();
    expect(screen.getByText(/response that could not be read/)).toBeInTheDocument();
    expect(screen.getByText('Workshop worldbook linked · Extensions: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Extensions/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the chosen candidate with a complete repair set and confirms its summary', async () => {
    const linked = record('linked_01234', { status: 'ambiguous', reasons: ['multiple-candidates'], actions: ['detach'] });
    const unlinked = record('unlinked_012', {
      status: 'ambiguous',
      reasons: ['unbound', 'multiple-candidates'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach'],
    });
    const { fake } = renderSection(inspection([linked, unlinked]));
    await screen.findByText('DaoYuan Workshop · linked_01234');

    fireEvent.click(screen.getByRole('button', { name: /^Repair/ }));
    const choices = screen.getByRole('radiogroup', { name: 'Select the character’s Workshop worldbook' });
    expect(screen.getByText(/their entries and SillyTavern links are preserved/))
      .toBeInTheDocument();
    const keep = screen.getByRole('button', { name: 'Confirm selection' });
    expect(keep).toBeDisabled();
    fireEvent.click(within(choices).getByRole('radio', { name: 'Select DaoYuan Workshop · unlinked_012' }));
    await act(async () => {
      fireEvent.click(keep);
    });

    expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
      { op: 'detach', handle: 'linked_01234' },
      { op: 'bind', handle: 'unlinked_012' },
    ]);
    const dialog = await screen.findByRole('dialog', { name: 'Confirm worldbook repair?' });
    expect(dialog).toHaveTextContent('worldbooks to link to this character: 1');
    expect(dialog).toHaveTextContent('worldbooks to remove Workshop character bindings from: 1');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm repair' }));
    });
    expect(fake.applyMaintenance).toHaveBeenCalledWith('preview_0123456789', 'c'.repeat(64), expect.any(Function));
    expect(await screen.findByText(/Changes saved/)).toBeInTheDocument();
  });

  it('confirms a deletion as irreversible', async () => {
    const released = record('detached_012', {
      status: 'detached',
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['delete'],
    });
    const { fake } = renderSection(inspection([released]));
    await screen.findByText('DaoYuan Workshop · detached_012');
    fireEvent.click(screen.getByRole('button', { name: /^Repair/ }));
    expect(screen.getByText('Everything is in order')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Delete worldbooks'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete DaoYuan Workshop · detached_012' }));
    });

    expect(fake.prepareMaintenance).toHaveBeenCalledWith('inspection_0123456789', [
      { op: 'delete', handle: 'detached_012' },
    ]);
    const dialog = await screen.findByRole('dialog', { name: 'Delete Workshop worldbook' });
    expect(dialog).toHaveTextContent('cannot be restored');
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
    fireEvent.click(screen.getByRole('button', { name: /^Migrate/ }));

    expect(screen.getByRole('button', { name: 'Open Local Preview' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Bob/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Open Local Preview' }));

    expect(onNavigateToPreview).toHaveBeenCalledOnce();
    expect(takeWorkshopMigrationHandoff()).toEqual({
      sourceLabel: 'Bob',
      packages: [{ packageId: 'mod:pub.one', displayName: 'One' }],
      bridgeReleaseId: 'release-1',
      bridgeGeneration: 3,
    });
  });

  it('explains partial links and copies an anomalous source without deleting the current installation', async () => {
    const source = record('renamed_01234', {
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
      status: 'invalid', reasons: ['name-mismatch'],
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
    });
    const { fake } = renderSection({
      ...inspection([record('bound_012345', { actions: ['delete'] }), source], 'bound_012345'),
      coverage: {
        worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'current-card',
      },
    });
    await screen.findByText(/Reading character links timed out/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to migration' }));
    fireEvent.click(screen.getByRole('radio', { name: /renamed_01234/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Open Local Preview' }));
    expect(takeWorkshopMigrationHandoff()?.packages).toEqual([
      { packageId: 'mod:pub.one', displayName: 'One' },
    ]);
    expect(fake.applyMaintenance).not.toHaveBeenCalled();

    const checks = fake.inspectInstallations.mock.calls.length;
    const notice = screen.getByRole('region', { name: 'Incomplete results' });
    await act(async () => fireEvent.click(within(notice).getByRole('button', { name: 'Check again' })));
    expect(fake.inspectInstallations).toHaveBeenCalledTimes(checks + 1);
  });
});
