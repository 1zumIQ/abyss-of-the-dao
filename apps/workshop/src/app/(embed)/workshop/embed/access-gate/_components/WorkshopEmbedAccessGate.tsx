'use client';

import { OpeningDirectoryBridge } from '@/modules/registry/ui/client/OpeningDirectoryBridge';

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
  state: 'unauthenticated' | 'denied' | 'unavailable';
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
  const openingDirectory = canonicalPath === '/workshop/embed/opening-presets';
  const content = state === 'unauthenticated'
    ? {
        title: openingDirectory ? '登录后继续浏览开局预设' : '登录后继续查看 Workshop 词条',
        description: '这个嵌入窗口还没有当前宿主分区的 Workshop 登录会话。',
        loginLabel: '使用 Discord 登录',
      }
    : state === 'denied'
      ? {
          title: '当前账户暂无 Workshop 访问权限',
          description: '可以切换到已加入测试名单的 Discord 账户后继续查看。',
          loginLabel: '切换 Discord 账户',
        }
      : {
          title: '暂时无法确认 Workshop 访问状态',
          description: 'Workshop 访问服务暂时不可用，请稍后重试。',
          loginLabel: null,
        };

  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopAccessGateRefreshBridge />
      {openingDirectory && <OpeningDirectoryBridge accessError={state === 'denied' ? 'forbidden' : state} />}
      <WorkshopEmbedStatus
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-embed-status__auth">
            {content.loginLabel === null
              ? (
                  <a
                    className="c-settings-account__action c-settings-account__action--primary"
                    href={safeReturnTo}
                  >
                    重新尝试
                  </a>
                )
              : (
                  <WorkshopLoginAction
                    className="c-settings-account__action c-settings-account__action--primary"
                    returnTo={safeReturnTo}
                  >
                    {content.loginLabel}
                  </WorkshopLoginAction>
                )}
          </div>
        )}
      />
    </WorkshopBrowserAuthProvider>
  );
}
