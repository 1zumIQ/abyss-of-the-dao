import { StatePanel } from '@/modules/shell/ui';

import { WorkshopAccessGateRefreshBridge } from './WorkshopAccessGateRefreshBridge';

export type WorkshopAccessGateStateProps = Readonly<{
  state: 'preparing' | 'denied';
}>;

export function WorkshopAccessGateState({
  state,
}: WorkshopAccessGateStateProps) {
  const content = state === 'preparing'
    ? {
        title: '创意工坊正在准备',
        description: '内测期间仅向受邀账户开放。你可以从左上角的设置登录 Discord。',
      }
    : {
        title: '当前账户暂无访问权限',
        description: '这个 Discord 账户尚未加入内测名单。你可以从左上角的设置退出或切换账户。',
      };

  return (
    <>
      <WorkshopAccessGateRefreshBridge />
      <StatePanel
        title={content.title}
        description={content.description}
      />
    </>
  );
}
