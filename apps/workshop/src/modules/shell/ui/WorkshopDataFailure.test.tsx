/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@/modules/client-data';

import { WorkshopDataFailure } from './WorkshopDataFailure';

const auth = vi.hoisted(() => ({
  facade: {} as { loadSession: ReturnType<typeof vi.fn> },
  loadSession: vi.fn(),
  snapshot: {
    status: 'authenticated',
    sessionRevision: 1,
    session: { sessionKey: 'session-a' },
  } as {
    status: 'authenticated' | 'unauthenticated';
    sessionRevision: number;
    session?: { sessionKey: string };
  },
}));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    facade: auth.facade,
    snapshot: auth.snapshot,
  }),
}));

vi.mock('./WorkshopLoginAction', () => ({
  WorkshopLoginAction: ({ children = '使用 Discord 登录' }: { children?: string }) => (
    <button type="button">{children}</button>
  ),
}));

beforeEach(() => {
  auth.loadSession.mockReset();
  auth.facade.loadSession = auth.loadSession;
  auth.snapshot = {
    status: 'authenticated',
    sessionRevision: 1,
    session: { sessionKey: 'session-a' },
  };
});

describe('WorkshopDataFailure', () => {
  it('reconciles an authenticated 401 once and never falls back to a login claim', async () => {
    auth.loadSession.mockResolvedValue({
      kind: 'authenticated',
      session: { sessionKey: 'session-a' },
    });
    const retry = vi.fn(async () => {
      throw new WorkshopDataError('http', 'still unauthorized', 401);
    });
    const view = render(
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'unauthorized', 401)}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );

    expect(screen.getByRole('heading', { name: '正在确认登录状态' }))
      .toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '登录状态未同步' }))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '使用 Discord 登录' }))
      .not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新登录' })).toBeInTheDocument();
    expect(auth.loadSession).toHaveBeenCalledOnce();
    expect(auth.loadSession).toHaveBeenCalledWith({ force: true });
    expect(retry).toHaveBeenCalledOnce();

    view.rerender(
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'unauthorized again', 401)}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );
    auth.snapshot = {
      status: 'authenticated',
      sessionRevision: 2,
      session: { sessionKey: 'session-a' },
    };
    view.rerender(
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'unauthorized after refresh', 401)}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );
    await waitFor(() => expect(auth.loadSession).toHaveBeenCalledOnce());
    expect(retry).toHaveBeenCalledOnce();
  });

  it('offers login only when the fresh browser session is absent', async () => {
    auth.snapshot = { status: 'unauthenticated', sessionRevision: 2 };

    render(
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'unauthorized', 401)}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={vi.fn()}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );

    expect(screen.getByRole('heading', { name: '登录后继续访问审核工作台' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' }))
      .toBeInTheDocument();
    expect(auth.loadSession).not.toHaveBeenCalled();
  });

  it('presents forbidden access without recommending another login', () => {
    render(
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'forbidden', 403)}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={vi.fn()}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );

    expect(screen.getByRole('heading', { name: '当前账号没有审核权限' }))
      .toBeInTheDocument();
    expect(screen.getByText('当前账号不能审核。')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '使用 Discord 登录' }))
      .not.toBeInTheDocument();
  });

  it('retries a recoverable data failure through the shared action', () => {
    const retry = vi.fn();
    render(
      <WorkshopDataFailure
        error={new WorkshopDataError('network', 'offline')}
        forbiddenDescription="当前账号不能审核。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="审核工作台"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
