/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { createUnprovisionedAuthoringDashboard } from '@daoyuan/editor/authoring/domain/dashboard';
import {
  createUnprovisionedAuthoringDashboardPage,
  type WorkshopAuthoringDashboardPageV1,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';
import type { AuthoringDashboardProps } from './AuthoringDashboard';

const api = vi.hoisted(() => ({
  read: vi.fn<(query: WorkshopAuthoringDashboardQueryV1) => Promise<WorkshopAuthoringDashboardPageV1>>(),
}));
vi.mock('../api/dashboard', () => ({ getAuthoringDashboardPage: api.read }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { status: 'authenticated', session: { sessionKey: 'session' } } }),
}));
vi.mock('@daoyuan/workshop-client/shell/DataFailure', () => ({
  DataFailure: ({ error }: { error: unknown }) => <div role="alert">{error instanceof Error ? error.message : 'Request failed'}</div>,
}));
vi.mock('./AuthoringDashboard', () => ({
  authoringDashboardRefreshInterval: () => 0,
  AuthoringDashboard: ({ dashboard, query, onQueryChange, isLoading, actionsDisabled }: AuthoringDashboardProps) => (
    <section>
      <h2>{isLoading ? 'Loading works' : 'Works'}</h2>
      <button onClick={() => onQueryChange({ ...query, ownership: 'others', offset: 0 })}>Other authors</button>
      <button onClick={() => onQueryChange({ ...query, ownership: 'mine', offset: 0 })}>My creations</button>
      <button disabled={actionsDisabled}>Edit work</button>
      {dashboard.packages.map((item) => <p key={item.packageRecordId}>{item.displayName}</p>)}
    </section>
  ),
}));

import { AuthoringDashboardData } from './AuthoringDashboardData';

function page(ownership: 'mine' | 'others', name: string): WorkshopAuthoringDashboardPageV1 {
  const result = createUnprovisionedAuthoringDashboardPage();
  return {
    ...result,
    permissions: { canCreateMod: true, canCreateDlc: true },
    query: { ...result.query, ownership },
    packages: [{
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      packageType: 'mod', createdByProfileId: null, slug: 'snow', displayName: name,
      stage: 'draft', version: '1.0.0', isReadOnly: false, removedAt: null,
      latestRelease: null, thumbnailPreview: null, latestRejection: null, actions: [],
      lastChangedAt: '2026-07-20T01:00:00.000Z',
    }],
    pagination: { totalCount: 1 },
  };
}

function mount(initial: AuthoringDashboardInitialState) {
  return render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
    <AuthoringDashboardData initial={initial} />
  </SWRConfig>);
}

describe('Dashboard query changes with the real SWR cache', () => {
  beforeEach(() => { api.read.mockReset(); });

  it('hides the previous ownership rows and can return from other authors to the SSR mine page', async () => {
    let resolveOthers!: (value: WorkshopAuthoringDashboardPageV1) => void;
    const others = new Promise<WorkshopAuthoringDashboardPageV1>((resolve) => { resolveOthers = resolve; });
    api.read.mockImplementation((query) => query.ownership === 'others'
      ? others
      : Promise.resolve(page('mine', 'My refreshed MOD')));
    mount({ kind: 'ready', sessionKey: 'session', dashboard: page('mine', 'My SSR MOD') });
    expect(screen.getByText('My SSR MOD')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Other authors' }));
    expect(screen.queryByText('My SSR MOD')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit work' })).toBeDisabled();
    await act(async () => resolveOthers(page('others', 'Other author MOD')));
    expect(await screen.findByText('Other author MOD')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'My creations' }));
    expect(screen.queryByText('Other author MOD')).not.toBeInTheDocument();
    expect(await screen.findByText('My refreshed MOD')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit work' })).toBeEnabled());
  });

  it('replaces an old full-list RSC payload and withdraws cached rows when authority is rejected', async () => {
    const legacy = { ...createUnprovisionedAuthoringDashboard(), packages: page('others', 'Legacy foreign MOD').packages };
    api.read.mockResolvedValue(page('mine', 'Current own MOD'));
    mount({ kind: 'ready', sessionKey: 'session', dashboard: legacy });
    expect(screen.queryByText('Legacy foreign MOD')).not.toBeInTheDocument();
    expect(await screen.findByText('Current own MOD')).toBeInTheDocument();

    api.read.mockRejectedValue(new WorkshopDataError('http', 'Access revoked', 403));
    fireEvent.click(screen.getByRole('button', { name: 'Other authors' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Access revoked');
    expect(screen.queryByText('Current own MOD')).not.toBeInTheDocument();
  });
});
