'use client';

import useSWR from 'swr';

import {
  shouldWithdrawWorkshopData,
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';
import { WorkshopDataFailure } from '@/modules/shell/ui/WorkshopDataFailure';
import { WorkshopStaleData } from '@/modules/shell/ui/WorkshopStaleData';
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
  if (
    snapshot.status === 'unauthenticated'
    || (initialActive && initial.kind === 'unauthenticated')
  ) {
    return (
      <WorkshopDataFailure
        error={new WorkshopDataError('http', 'Authentication required', 401)}
        forbiddenDescription="当前账号不能使用创作中心。"
        forbiddenTitle="当前账号没有创作权限"
        onRetry={mutate}
        returnTo="/workshop/dashboard"
        scopeLabel="创作中心"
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
      <WorkshopDataFailure
        error={error}
        forbiddenDescription="当前账号不能使用创作中心。"
        forbiddenTitle="当前账号没有创作权限"
        onRetry={mutate}
        returnTo="/workshop/dashboard"
        scopeLabel="创作中心"
      />
    );
  }

  return (
    <WorkshopStaleData
      active={Boolean(error)}
      error={error}
      description="本次刷新失败。作品仍可查看，但创建、编辑与删除操作已暂停。"
      legend="过期创作数据；相关操作已暂停"
      onRetry={mutate}
    >
      <AuthoringDashboard actionsDisabled={Boolean(error)} dashboard={data} />
    </WorkshopStaleData>
  );
}
