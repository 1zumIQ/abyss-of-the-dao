'use client';

import { Button } from '@daoyuan/ui/button';
import useSWR from 'swr';

import {
  shouldWithdrawWorkshopData,
  workshopDataAccessKind,
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';
import { WorkshopLoginAction } from '@/modules/shell/ui/WorkshopLoginAction';
import {
  useWorkshopBrowserAuth,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

import { getAuthoringDashboard } from '../api/dashboard';
import {
  authoringDashboardRefreshInterval,
  AuthoringDashboard,
} from './AuthoringDashboard';
import type {
  AuthoringDashboardInitialState,
} from '@/modules/authoring/domain/dashboard-initial-state';

const dashboardKey = workshopDataKeys.authoringDashboard();

function initialStateMatchesAuthority(
  initial: AuthoringDashboardInitialState,
  snapshot: ReturnType<typeof useWorkshopBrowserAuth>['snapshot'],
): boolean {
  if (snapshot.session) {
    return initial.kind === 'ready'
      && initial.sessionKey === snapshot.session.sessionKey;
  }
  if (snapshot.status === 'unauthenticated') {
    return initial.kind === 'unauthenticated';
  }
  return true;
}

export function AuthoringDashboardData({
  initial,
}: Readonly<{
  initial: AuthoringDashboardInitialState;
}>) {
  const { snapshot } = useWorkshopBrowserAuth();
  const initialActive = initialStateMatchesAuthority(initial, snapshot);
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useSWR<
    Awaited<ReturnType<typeof getAuthoringDashboard>>,
    WorkshopDataError
  >(
    dashboardKey,
    getAuthoringDashboard,
    {
      fallbackData: initialActive && initial.kind === 'ready'
        ? initial.dashboard
        : undefined,
      revalidateOnMount: initialActive ? false : undefined,
      refreshInterval: authoringDashboardRefreshInterval,
    },
  );
  const access = workshopDataAccessKind(error);

  if (
    access === 'authentication'
    || snapshot.status === 'unauthenticated'
    || (initialActive && initial.kind === 'unauthenticated')
  ) {
    return (
      <StatePanel
        title="登录后管理你的作品"
        description="Workshop 使用道渊 Discord 账号登录，登录后即可创建 MOD、编辑草稿并跟踪审核与发布进度。"
        action={(
          <WorkshopLoginAction
            className="c-button c-button--lg"
            returnTo="/workshop/dashboard"
          />
        )}
      />
    );
  }

  if (isLoading && !data) {
    return (
      <StatePanel
        eyebrow="创作中心"
        title="正在读取你的作品…"
        description="正在加载草稿、审核与发布状态。"
      />
    );
  }

  if (!data || shouldWithdrawWorkshopData(error)) {
    return (
      <StatePanel
        eyebrow="创作中心"
        title="暂时无法读取作品"
        description={error instanceof Error ? error.message : '请稍后重试。'}
        action={(
          <Button
            type="button"
            variant="outline"
            onClick={() => { void mutate(); }}
          >
            重新读取
          </Button>
        )}
      />
    );
  }

  return <AuthoringDashboard dashboard={data} />;
}
