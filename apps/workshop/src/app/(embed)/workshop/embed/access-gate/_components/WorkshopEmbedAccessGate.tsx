'use client';

import {
  WorkshopAccessGateRefreshBridge,
} from '@/modules/access/ui';
import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';
import {
  WorkshopLoginAction,
} from '@/modules/shell/ui/WorkshopLoginAction';
import {
  normalizeWorkshopReturnTo,
  WorkshopBrowserAuthProvider,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

export type WorkshopEmbedAccessGateProps = Readonly<{
  state: 'preparing' | 'denied';
  returnTo: string;
}>;

export function WorkshopEmbedAccessGate({
  state,
  returnTo,
}: WorkshopEmbedAccessGateProps) {
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const canonicalPath = new URL(
    safeReturnTo,
    'https://workshop.daoyuan.invalid',
  ).pathname;
  const content = state === 'preparing'
    ? {
        title: '登录后继续查看 Workshop 词条',
        description: '这个嵌入窗口还没有当前宿主分区的 Workshop 登录会话。',
        action: '使用 Discord 登录',
      }
    : {
        title: '当前账户暂无 Workshop 访问权限',
        description: '可以切换到已加入测试名单的 Discord 账户后继续查看。',
        action: '切换 Discord 账户',
      };

  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopAccessGateRefreshBridge />
      <WorkshopEmbedStatus
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-embed-status__auth">
            <WorkshopLoginAction
              className="c-settings-account__action c-settings-account__action--primary"
              returnTo={safeReturnTo}
            >
              {content.action}
            </WorkshopLoginAction>
          </div>
        )}
      />
    </WorkshopBrowserAuthProvider>
  );
}
