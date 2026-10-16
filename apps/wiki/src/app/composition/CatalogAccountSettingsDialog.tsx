'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { chromeMessages } from './chrome-messages';

import {
  getDiscordLoginDisclosure,
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { PillButton } from '@/shared/ui/PillButton';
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
  const t = useTranslations(chromeMessages);
  const store = useApplauseStore();
  const quota = useApplauseQuota();

  useEffect(() => {
    if (enabled) void store.ensureQuota();
  }, [enabled, store]);

  return (
    <div className="c-settings-account__quota">
      <div>
        <span>{t('applause')}</span>
        <strong>{quota.state === 'unknown' ? '…' : quota.remaining}</strong>
      </div>
      <p>{t('refreshedDaily')}</p>
    </div>
  );
}

export function CatalogAccountSettingsDialog({
  settings,
}: {
  settings: AuthSettingsDialogRenderProps;
}) {
  const t = useTranslations(chromeMessages);
  const { locale } = useLocale();
  const hasApplauseAuthorization = settings.consumerAuthorizations.some(
    (authorization) => authorization.consumerPolicyId === WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  );
  const connected = Boolean(settings.session) || hasApplauseAuthorization;
  return (
    <ApplauseCoreBoundary enabled={settings.open}>
      <AccountSettingsDialog
        open={settings.open}
        onOpenChange={settings.onOpenChange}
        providerLabel="Discord"
        loading={settings.status === 'loading' || settings.status === 'unknown'}
        legalDocument={getDaoyuanWikiLegalDocument(locale)}
        legalVersion={DAOYUAN_WIKI_LEGAL_VERSION}
        account={settings.session ? {
          identityKey: settings.session.sessionKey,
          avatarUrl: settings.session.profile.avatarUrl,
          avatarAlt: t('avatar', { name: settings.session.profile.displayName }),
          displayName: settings.session.profile.displayName,
          secondaryLabel: `@${settings.session.profile.username}`,
        } : undefined}
        connected={hasApplauseAuthorization}
        error={settings.error}
        errorAction={settings.logoutFailed && !connected ? (
          <PillButton type="button" variant="outline" disabled={settings.logoutPending} onClick={settings.onLogout}>
            {t('retryLogout')}
          </PillButton>
        ) : undefined}
        notice={settings.notice}
        loginPending={settings.loginPending}
        loginContinuation={settings.continuation ? {
          label: settings.continuation === 'authorize' ? t('continueLogin') : t('continueAfterAuthorization'),
          onContinue: settings.onContinueLogin,
        } : undefined}
        onLogin={settings.onLogin}
        onLogout={settings.onLogout}
        logoutPending={settings.logoutPending}
        logoutLabel={settings.logoutFailed ? t('retryLogout') : undefined}
        accountSupplement={(
          <>
            {!settings.session ? <p>{t('applauseAvailable')}</p> : null}
            <ApplauseSettingsQuota enabled={settings.open && connected} />
          </>
        )}
        disconnectedDescription={t('applauseLogin')}
        privacyDescription={connected ? undefined : getDiscordLoginDisclosure(locale)}
        sections={[{
          id: 'image',
          label: t('images'),
          icon: <ImageIcon aria-hidden="true" />,
          content: <ImageSettingsSection />,
        }]}
      />
    </ApplauseCoreBoundary>
  );
}
