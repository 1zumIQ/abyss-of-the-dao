/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { CleanupData } from './CleanupData';

type LaneState = {
  data: { items: []; nextCursor: null } | undefined;
  error: unknown;
  isLoading: boolean;
  mutate: ReturnType<typeof vi.fn>;
};

const mocks = vi.hoisted(() => ({
  auth: { status: 'unauthenticated' as 'authenticated' | 'unauthenticated' },
  loadSession: vi.fn(),
  lanes: {} as Record<
    'publications' | 'privateObjects' | 'scriptReviewReports' | 'uploads',
    LaneState
  >,
}));

vi.mock('./hooks', () => ({
  useAdministrationPrivateObjectCleanup: () => mocks.lanes.privateObjects,
  useAdministrationPublicationCleanup: () => mocks.lanes.publications,
  useAdministrationScriptReviewReportCleanup: () => mocks.lanes.scriptReviewReports,
  useAdministrationUploadCleanup: () => mocks.lanes.uploads,
}));

vi.mock('../admin-page', () => ({
  AdministrationPage: ({ children }: Readonly<{ children: ReactNode }>) => children,
  AdministrationReturnActions: () => null,
}));

vi.mock('../cleanup-administration', () => ({
  CleanupLaneSummary: () => null,
  PrivateObjectCleanupSection: () => <h2>Private asset reclamation</h2>,
  PublicationCleanupSection: () => <h2>Publication asset cleanup</h2>,
  ScriptReviewReportCleanupSection: () => <h2>Script analysis report cleanup</h2>,
  UploadCleanupSection: () => <h2>Expired upload cleanup</h2>,
}));

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    facade: { loadSession: mocks.loadSession },
    snapshot: { status: mocks.auth.status },
  }),
}));

vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: () => <button type="button">Sign in</button>,
}));

const queries = {
  uploads: { cursor: null, limit: 50 },
  privateObjects: { cursor: null, limit: 50 },
  publications: { cursor: null, limit: 50 },
  scriptReviewReports: { cursor: null, limit: 50 },
} as const;

function lane(input: Partial<Pick<LaneState, 'data' | 'error'>> = {}): LaneState {
  return {
    data: 'data' in input ? input.data : { items: [], nextCursor: null },
    error: input.error,
    isLoading: false,
    mutate: vi.fn(async () => undefined),
  };
}

beforeEach(() => {
  mocks.auth.status = 'unauthenticated';
  mocks.loadSession.mockReset();
  mocks.lanes.uploads = lane();
  mocks.lanes.privateObjects = lane();
  mocks.lanes.publications = lane();
  mocks.lanes.scriptReviewReports = lane();
});

describe('CleanupData access failures', () => {
  it('shows one sign-in failure when every lane loses access', () => {
    for (const key of ['uploads', 'privateObjects', 'publications', 'scriptReviewReports'] as const) {
      mocks.lanes[key] = lane({ error: new WorkshopDataError('http', '请先登录', 401) });
    }
    render(<CleanupData queries={queries} />);

    expect(screen.getAllByRole('heading', { name: 'Sign in to manage the Workshop' }))
      .toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Expired upload cleanup' }))
      .not.toBeInTheDocument();
  });

  it('reconciles the session once and reloads every lane', async () => {
    mocks.auth.status = 'authenticated';
    mocks.loadSession.mockResolvedValue({ kind: 'authenticated' });
    mocks.lanes.uploads = lane({ error: new WorkshopDataError('http', '请先登录', 401) });
    mocks.lanes.privateObjects = lane({
      data: undefined,
      error: new WorkshopDataError('http', '请先登录', 401),
    });
    render(<CleanupData queries={queries} />);

    expect(await screen.findAllByRole('heading', { name: /needs to be refreshed/iu }))
      .toHaveLength(1);
    expect(mocks.loadSession).toHaveBeenCalledTimes(1);
    expect(mocks.lanes.uploads.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.lanes.privateObjects.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.lanes.publications.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.lanes.scriptReviewReports.mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps an ordinary lane failure beside the lanes that loaded', () => {
    mocks.lanes.uploads = lane({
      data: undefined,
      error: new WorkshopDataError('http', '暂不可用', 503),
    });
    render(<CleanupData queries={queries} />);

    expect(screen.getByRole('heading', { name: 'Administration couldn’t load' }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Private asset reclamation' }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Publication asset cleanup' }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Script analysis report cleanup' }))
      .toBeInTheDocument();
  });
});
