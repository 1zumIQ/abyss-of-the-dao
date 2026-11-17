'use client';

import { defineMessages } from '@daoyuan/i18n/core';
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

const errorReportingMessages = defineMessages({
  en: {
    diagnostics: 'Diagnostics',
    privacyPreferences: 'Privacy',
    shareReports: 'Error reports help improve the WIKI, Workshop and Tavern connection.',
    automaticallySend: 'Diagnostics',
    offByDefault: 'Sends error reports automatically. Off by default.',
    reportContents: 'Reports include error details, stack traces, browser and Tavern versions, and related settings or character, worldbook and regex excerpts, which may be private.',
    browserScope: 'Applies to the WIKI and Workshop in this browser only. Website errors may still be recorded separately.',
    unavailable: 'Reporting unavailable',
    continueUsing: 'You can keep using the site.',
    notSaved: 'Couldn’t save setting',
    reportingStopped: 'Reporting is off on this page. Try again and recheck this setting next visit.',
  },
  zh: {
    diagnostics: '诊断信息',
    privacyPreferences: '隐私',
    shareReports: '错误报告可帮助改进 WIKI、工坊及酒馆连接。',
    automaticallySend: '诊断信息',
    offByDefault: '自动发送错误报告，默认关闭。',
    reportContents: '报告包含错误详情、调用栈、浏览器和酒馆版本，以及相关设置、角色、世界书或正则片段（可能含私人内容）。',
    browserScope: '仅对此浏览器中的 WIKI 和工坊生效。网站自身错误仍可能单独记录。',
    unavailable: '报告暂不可用',
    continueUsing: '仍可继续使用本站。',
    notSaved: '无法保存设置',
    reportingStopped: '此页面已停止发送报告。请重试，并在下次打开本站时检查此设置。',
  },
});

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
