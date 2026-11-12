import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';

import { ModalInteractionProvider } from './ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider, useRouteModalCoordinator } from './RouteModalCoordinator';
import { resolveRootSlotModalRoute } from './source-resolvers';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => router });
});

const TARGET = '/v51/characters/Lin';
const probe: { coordinator: ReturnType<typeof useRouteModalCoordinator> | null } = { coordinator: null };

function Probe() {
  const coordinator = useRouteModalCoordinator();
  useEffect(() => {
    probe.coordinator = coordinator;
  });
  return <output>{coordinator.routeModalBackgroundPath ?? 'none'}</output>;
}

/** A mounted route modal, as its shell reports itself to the coordinator. */
function MountedModal() {
  const { trackMountedRouteModal, completeRouteModalOpen } = useRouteModalCoordinator();
  useEffect(() => {
    const untrack = trackMountedRouteModal(TARGET);
    completeRouteModalOpen(TARGET);
    return untrack;
  }, [completeRouteModalOpen, trackMountedRouteModal]);
  return null;
}

function renderCoordinator(children: ReactNode = null) {
  return render(
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>
        <Probe />
        {children}
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>,
  );
}

function open() {
  act(() => {
    probe.coordinator!.openRouteModal({
      source: 'changelog',
      targetRoute: resolveRootSlotModalRoute(TARGET),
      backgroundPath: '/changelog',
      context: { variant: 'changelog' },
    });
  });
}

describe('the page a route modal is open over', () => {
  it('is none without a modal', () => {
    renderCoordinator();
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });

  it('is the opening\'s background from the click until the modal is gone', async () => {
    const view = renderCoordinator();
    open();
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');

    // The modal mounts and completes its opening: still the same background.
    view.rerender(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <Probe />
          <MountedModal />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );
    expect(probe.coordinator!.isRouteModalOpening).toBe(false);
    expect(probe.coordinator!.hasActiveRouteModal).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');
  });

  it('is forgotten when the opening is cancelled', () => {
    renderCoordinator();
    open();
    act(() => {
      probe.coordinator!.cancelRouteModalOpen();
    });
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });
});
