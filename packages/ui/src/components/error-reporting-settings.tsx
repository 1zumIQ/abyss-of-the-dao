'use client';

import { errorReportingMessages } from '@daoyuan/ui/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  readErrorReportingPreference,
  subscribeErrorReportingPreference,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { ShieldAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import {
  AccountPrivacyDisclosure,
  type AccountSettingsSection,
} from '@daoyuan/ui/account-settings-dialog';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';

/** The origin-wide diagnostics opt-in. `available` reports whether this deployment can send reports. */
function ErrorReportingSettings({ available }: Readonly<{ available: boolean }>) {
  const t = useTranslations(errorReportingMessages);
  const privacyId = useId();
  const scopeId = useId();
  const [preference, setPreference] = useState(() => ({
    enabled: false,
    storageAvailable: true,
  }));

  useEffect(() => {
    const refresh = () => setPreference(readErrorReportingPreference());
    refresh();
    return subscribeErrorReportingPreference(refresh);
  }, []);

  return (
    <div className="c-settings-rows">
      <p>{t('shareReports')}</p>
      <SettingsToggleRow
        label={t('automaticallySend')}
        description={t('offByDefault')}
        aria-describedby={`${privacyId} ${scopeId}`}
        checked={preference.enabled}
        disabled={!available && !preference.enabled}
        onCheckedChange={(enabled) => {
          writeErrorReportingPreference(enabled);
          setPreference(readErrorReportingPreference());
        }}
      />
      <AccountPrivacyDisclosure id={privacyId}>{t('reportContents')}</AccountPrivacyDisclosure>
      <p id={scopeId}>{t('browserScope')}</p>
      {!available ? (
        <FeedbackStatus
          className="justify-start"
          label={t('diagnostics')}
          tone="info"
          summary={t('unavailable')}
          message={t('continueUsing')}
        />
      ) : null}
      {!preference.storageAvailable ? (
        <FeedbackStatus
          className="justify-start"
          label={t('diagnostics')}
          tone="error"
          summary={t('notSaved')}
          message={t('reportingStopped')}
        />
      ) : null}
    </div>
  );
}

/** Settings dialog section for the diagnostics opt-in. */
export function useErrorReportingSettingsSection(available: boolean): AccountSettingsSection {
  const t = useTranslations(errorReportingMessages);
  return {
    id: 'error-reporting',
    label: t('diagnostics'),
    icon: <ShieldAlert aria-hidden="true" />,
    eyebrow: t('privacyPreferences'),
    title: t('diagnostics'),
    content: <ErrorReportingSettings available={available} />,
  };
}
