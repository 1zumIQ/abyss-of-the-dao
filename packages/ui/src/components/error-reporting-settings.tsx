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
    privacyPreferences: 'Privacy preferences',
    shareReports: 'Share error reports to help improve the DaoYuan WIKI, Workshop and its Tavern connection.',
    automaticallySend: 'Automatically send diagnostics',
    offByDefault: 'Off by default. Turn off to stop sending new reports.',
    reportContents: 'Reports include error details, stack traces, browser and Tavern versions, and related settings or character, worldbook, and regex excerpts. These excerpts may contain private content.',
    browserScope: 'This setting applies to the WIKI and Workshop in this browser only. Website errors may still be recorded separately.',
    unavailable: 'Reporting is unavailable',
    continueUsing: 'You can continue using the site.',
    notSaved: 'Setting could not be saved',
    reportingStopped: 'Reporting is off on this page. Try again and check this setting when you reopen the site.',
  },
  zh: {
    diagnostics: '诊断信息',
    privacyPreferences: '隐私偏好',
    shareReports: '分享错误报告，帮助改进道渊 WIKI、工坊及其与酒馆的连接。',
    automaticallySend: '自动发送诊断信息',
    offByDefault: '默认关闭，关闭后停止发送新报告。',
    reportContents: '报告包含错误详情、调用栈、浏览器和酒馆版本，以及相关设置、角色、世界书或正则片段。这些片段可能包含私人内容。',
    browserScope: '此设置仅在当前浏览器的 WIKI 和工坊中生效。网站自身的运行错误仍可能被单独记录。',
    unavailable: '暂时无法发送报告',
    continueUsing: '你仍可继续使用本站。',
    notSaved: '无法保存设置',
    reportingStopped: '当前页面已停止发送报告。请重试，并在重新打开本站时检查此设置。',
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
