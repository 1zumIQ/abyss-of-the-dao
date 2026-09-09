'use client';

import {
  DAOYUAN_DISCORD_LOGIN_DISCLOSURE,
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { Image as ImageIcon } from 'lucide-react';
import { useEffect } from 'react';

import type { AuthSettingsDialogRenderProps } from '@/modules/auth/client/AuthProvider';
import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client/ApplauseCoreBoundary';
import {
  useApplauseQuota,
  useApplauseStore,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import { ImageSettingsSection } from '@/modules/catalog/preferences/ui/ImageSettingsSection';


function ApplauseSettingsQuota({ enabled }: { enabled: boolean }) {
  const store = useApplauseStore();
  const quota = useApplauseQuota();

  useEffect(() => {
    if (enabled) void store.ensureQuota();
  }, [enabled, store]);

  return (
    <div className="c-settings-account__quota">
      <div>
        <span>赞数</span>
        <strong>{quota.state === 'unknown' ? '…' : quota.remaining}</strong>
      </div>
      <p>每日自动刷新</p>
    </div>
  );
}

export function CatalogAccountSettingsDialog({
  settings,
}: {
  settings: AuthSettingsDialogRenderProps;
}) {
  return (
    <ApplauseCoreBoundary enabled={settings.open}>
      <AccountSettingsDialog
        open={settings.open}
        onOpenChange={settings.onOpenChange}
        providerLabel="Discord"
        loading={settings.status === 'loading' || settings.status === 'unknown'}
        legalDocument={DAOYUAN_WIKI_LEGAL_DOCUMENT}
        legalVersion={DAOYUAN_WIKI_LEGAL_VERSION}
        account={settings.session ? {
          identityKey: settings.session.sessionKey,
          avatarUrl: settings.session.profile.avatarUrl,
          avatarAlt: `${settings.session.profile.displayName} 的 Discord 头像`,
          displayName: settings.session.profile.displayName,
          secondaryLabel: `@${settings.session.profile.username}`,
        } : undefined}
        error={settings.error}
        notice={settings.notice}
        loginPending={settings.loginPending}
        loginContinuation={settings.continuation ? {
          label: settings.continuation === 'authorize' ? '继续 Discord 登录' : '已完成授权，继续',
          onContinue: settings.onContinueLogin,
        } : undefined}
        onLogin={settings.onLogin}
        onLogout={settings.onLogout}
        accountSupplement={(
          <ApplauseSettingsQuota
            enabled={settings.open
              && settings.status === 'authenticated'
              && Boolean(settings.session)}
          />
        )}
        disconnectedDescription="登录 Discord 后即可点赞。每日点赞额度会与账户绑定，每天自动刷新。"
        privacyDescription={DAOYUAN_DISCORD_LOGIN_DISCLOSURE}
        sections={[{
          id: 'image',
          label: '图片',
          icon: <ImageIcon aria-hidden="true" />,
          content: <ImageSettingsSection />,
        }]}
      />
    </ApplauseCoreBoundary>
  );
}
