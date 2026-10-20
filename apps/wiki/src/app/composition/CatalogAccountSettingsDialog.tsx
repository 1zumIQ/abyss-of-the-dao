'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { chromeMessages } from './chrome-messages';

import {
  getDiscordLoginDisclosure,
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { readBrowserSentryDsn } from '@daoyuan/monitoring/sentry';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { useErrorReportingSettingsSection } from '@daoyuan/ui/error-reporting-settings';
import { Image as ImageIcon } from 'lucide-react';
import { useEffect } from 'react';

import type { AuthSettingsDialogRenderProps } from '@/modules/auth/client/AuthProvider';
import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client/ApplauseCoreBoundary';
import {
  useApplauseQuota,
  useApplauseStore,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import {
  ImageSettingsSection,
  useImageSettingsSectionMetadata,
} from '@/modules/catalog/preferences/ui/ImageSettingsSection';

function ApplauseSettingsQuota({ enabled }: { enabled: boolean }) {
  const t = useTranslations(chromeMessages);
  const store = useApplauseStore();
  const quota = useApplauseQuota();

  useEffect(() => {
    if (enabled) void store.ensureQuota();
  }, [enabled, store]);

  const known = quota.state !== 'unknown';
  const percent = known ? (quota.remaining / quota.limit) * 100 : 0;

  return (
    <div className="c-settings-account__quota" data-state={quota.state}>
      <div className="c-settings-account__quota-summary">
        <span className="c-settings-account__quota-label">
          {t('applause')}
          <span className="c-settings-account__quota-reset">{t('refreshedDaily')}</span>
        </span>
        <span className="c-settings-account__quota-value">
          <strong>{known ? quota.remaining : '…'}</strong>
          {known ? <span> / {quota.limit}</span> : null}
        </span>
      </div>
      <div
        className="c-settings-account__quota-track"
        role="progressbar"
        aria-label={t('applause')}
        aria-valuemin={0}
        aria-valuemax={quota.limit}
        aria-valuenow={known ? quota.remaining : undefined}
      >
        <span className="c-settings-account__quota-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function CatalogAccountSettingsDialog({
  settings,
}: {
  settings: AuthSettingsDialogRenderProps;
}) {
  const t = useTranslations(chromeMessages);
  const imageSection = useImageSettingsSectionMetadata();
  const errorReportingSection = useErrorReportingSettingsSection(readBrowserSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null);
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
        notice={settings.notice}
        loginPending={settings.loginPending}
        loginContinuation={settings.continuation ? {
          label: settings.continuation === 'authorize' ? t('continueLogin') : t('continueAfterAuthorization'),
          onContinue: settings.onContinueLogin,
        } : undefined}
        onLogin={settings.onLogin}
        onLogout={settings.onLogout}
        logoutPending={settings.logoutPending}
        logoutFailed={settings.logoutFailed}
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
          eyebrow: imageSection.eyebrow,
          title: imageSection.title,
          content: <ImageSettingsSection />,
        }, errorReportingSection]}
      />
    </ApplauseCoreBoundary>
  );
}
