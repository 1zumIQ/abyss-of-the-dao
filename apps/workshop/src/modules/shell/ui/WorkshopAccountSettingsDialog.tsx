'use client';

import { isBrowserAuthLoginPending } from '@daoyuan/auth/browser';
import {
  DAOYUAN_DISCORD_LOGIN_DISCLOSURE,
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  AccountPrivacyDisclosure,
  AccountSettingsDialog,
  SettingsToggleRow,
  type AccountSettingsDialogProps,
} from '@daoyuan/ui/account-settings-dialog';
import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { ShieldAlert } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { readWorkshopBrowserSentryDsn } from '@/platform/observability';
import {
  readWorkshopErrorReportingPreference,
  subscribeWorkshopErrorReportingPreference,
  writeWorkshopErrorReportingPreference,
} from '@/platform/observability/client/error-reporting-preference';
import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';

import { WORKSHOP_MODAL_CHROME_CLASSES } from './WorkshopOverlay';
import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

export type WorkshopAccountSettingsDialogProps = Readonly<{
  open: boolean;
  onOpenChange(open: boolean): void;
  returnTo: string;
  consumerPolicyId?: ConsumerPolicyId;
  initialError?: string;
  onConsumerAuthorized?(): void;
  onCloseAutoFocus?: AccountSettingsDialogProps['onCloseAutoFocus'];
}>;

function WorkshopErrorReportingSettings() {
  const titleId = useId();
  const privacyId = useId();
  const scopeId = useId();
  const [preference, setPreference] = useState(() => ({
    enabled: false,
    storageAvailable: true,
  }));
  const reportingAvailable = readWorkshopBrowserSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;

  useEffect(() => {
    const refresh = () => setPreference(readWorkshopErrorReportingPreference());
    refresh();
    return subscribeWorkshopErrorReportingPreference(refresh);
  }, []);

  return (
    <div aria-labelledby={titleId}>
      <div className="c-settings-dialog__section-heading">
        <div className="c-settings-dialog__section-title">
          <p className="c-settings-dialog__eyebrow">隐私偏好</p>
          <div className="c-settings-dialog__section-title-row">
            <h2 id={titleId}>诊断信息</h2>
          </div>
        </div>
      </div>
      <div className="c-settings-account c-settings-account--disconnected">
        <p>
          开启后，你的浏览器会自动向道渊 WIKI/工坊发送诊断信息，帮助排查工坊和已连接酒馆中的问题。
        </p>
        <SettingsToggleRow
          label="自动发送诊断信息"
          description="默认关闭，关闭后不再发送新的诊断信息。"
          aria-describedby={`${privacyId} ${scopeId}`}
          checked={preference.enabled}
          disabled={!reportingAvailable && !preference.enabled}
          onCheckedChange={(enabled) => {
            if (writeWorkshopErrorReportingPreference(enabled) && enabled) {
              loadWorkshopBrowserObservability(
                process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
                process.env.NEXT_PUBLIC_SENTRY_DSN,
              );
            }
            setPreference(readWorkshopErrorReportingPreference());
          }}
        />
        <AccountPrivacyDisclosure id={privacyId}>
          诊断信息包括错误详情、出错位置和运行警告，可能带有角色、世界书或正则规则等私人内容。
        </AccountPrivacyDisclosure>
        <p id={scopeId}>
          选择保存在当前浏览器中。换设备、浏览器或酒馆后，请检查此设置。网站自身的运行故障仍可能由道渊 WIKI/工坊记录。
        </p>
        {!reportingAvailable ? (
          <FeedbackStatus
            label="诊断信息"
            tone="info"
            summary="诊断信息发送不可用"
            message="目前无法发送诊断信息，你仍可正常使用工坊。"
          />
        ) : null}
        {!preference.storageAvailable ? (
          <FeedbackStatus
            label="诊断信息"
            tone="error"
            summary="设置未保存，本页已停止发送"
            message="无法保存设置，当前页面已停止发送诊断信息。请重试；重新打开工坊时，请检查开关状态。"
          />
        ) : null}
      </div>
    </div>
  );
}

export function WorkshopAccountSettingsDialog({
  open,
  onOpenChange,
  returnTo,
  consumerPolicyId,
  initialError,
  onConsumerAuthorized,
  onCloseAutoFocus,
}: WorkshopAccountSettingsDialogProps) {
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [error, setError] = useState<string | undefined>(initialError);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const loginPolicyId = consumerPolicyId ?? WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID;
  const consumerCompleted = useRef(false);
  const completeConsumer = useCallback(() => {
    if (!consumerPolicyId || consumerCompleted.current) return;
    consumerCompleted.current = true;
    onConsumerAuthorized?.();
  }, [consumerPolicyId, onConsumerAuthorized]);
  const loginGeneration = useRef<number | undefined>(undefined);
  const cancelOwnLogin = useCallback(() => {
    if (loginGeneration.current === facade.getSnapshot().flow.generation) {
      facade.cancelLogin();
    }
    loginGeneration.current = undefined;
  }, [facade]);

  useEffect(() => {
    return facade.subscribeLoginResults((result) => {
      switch (result.kind) {
        case 'authenticated':
          setError(undefined);
          setLogoutFailed(false);
          completeConsumer();
          return;
        case 'authorized':
          if (result.authorization.consumerPolicyId !== loginPolicyId) return;
          setError(undefined);
          setLogoutFailed(false);
          completeConsumer();
          return;
        case 'failure':
          setError(result.presentation.message);
          return;
        case 'user-cancelled':
          setError(result.presentation.message);
          return;
        case 'redirected':
          return;
      }
    });
  }, [
    completeConsumer,
    facade,
    loginPolicyId,
  ]);

  useEffect(() => {
    let active = true;
    if (!open) {
      return () => {
        active = false;
      };
    }
    consumerCompleted.current = false;
    void facade.requireConsumer(loginPolicyId).then((result) => {
      if (!active) return;
      if (result.kind === 'authorized') {
        completeConsumer();
        return;
      }
      if (result.kind === 'failure') {
        setError(result.presentation.message);
      }
    });
    return () => {
      active = false;
    };
  }, [
    completeConsumer,
    facade,
    loginPolicyId,
    open,
  ]);

  useEffect(() => cancelOwnLogin, [cancelOwnLogin, consumerPolicyId, open, safeReturnTo]);

  async function logout(): Promise<void> {
    setLogoutPending(true);
    setError(undefined);
    const result = await facade.logout();
    setLogoutFailed(result.kind === 'failure');
    if (result.kind === 'failure') {
      setError(result.presentation.message);
    }
    setLogoutPending(false);
  }

  const session = snapshot.session;
  const hasDownloadAuthorization = snapshot.consumerAuthorizations.some(
    (authorization) => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );

  return (
    <AccountSettingsDialog
      sections={[{
        id: 'error-reporting',
        label: '诊断信息',
        icon: <ShieldAlert aria-hidden="true" />,
        content: <WorkshopErrorReportingSettings />,
      }]}
      classNames={WORKSHOP_MODAL_CHROME_CLASSES}
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) cancelOwnLogin();
        onOpenChange(nextOpen);
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      providerLabel="Discord"
      loading={snapshot.status === 'unknown' || snapshot.status === 'loading'}
      legalDocument={DAOYUAN_WIKI_LEGAL_DOCUMENT}
      legalVersion={DAOYUAN_WIKI_LEGAL_VERSION}
      account={session ? {
        identityKey: session.sessionKey,
        avatarUrl: session.profile.avatarUrl,
        avatarAlt: `${session.profile.displayName} 的 Discord 头像`,
        displayName: session.profile.displayName,
        secondaryLabel: `@${session.profile.username}`,
      } : undefined}
      connected={hasDownloadAuthorization}
      disconnectedDescription={consumerPolicyId
        ? '重新登录 Discord 后即可继续下载并应用所选 Workshop 内容。'
        : '登录 Discord 后即可下载并应用 Workshop 内容。创建 MOD、编辑草稿时会继续验证登录。'}
      privacyDescription={`${DAOYUAN_DISCORD_LOGIN_DISCLOSURE} 发布作品后，Discord 昵称和头像会公开展示；头像由 Discord CDN 提供，地址包含你的 Discord 用户 ID。`}
      error={error}
      errorAction={logoutFailed && !session && !hasDownloadAuthorization ? (
        <Button type="button" variant="outline" disabled={logoutPending} onClick={() => { void logout(); }}>
          重试退出登录
        </Button>
      ) : undefined}
      notice={snapshot.flow.notice}
      loginPending={isBrowserAuthLoginPending(snapshot.flow)}
      loginContinuation={snapshot.flow.continuation ? {
        label: snapshot.flow.continuation === 'authorize'
          ? '继续 Discord 登录'
          : '已完成授权，继续',
        onContinue: () => facade.continueLogin(),
      } : undefined}
      logoutPending={logoutPending}
      logoutLabel={logoutFailed ? '重试退出登录' : undefined}
      onLogin={() => {
        setError(undefined);
        setLogoutFailed(false);
        facade.startLogin(consumerPolicyId ? 'prompt' : 'settings', {
          returnTo: safeReturnTo,
          consumerPolicyId: loginPolicyId,
        });
        loginGeneration.current = facade.getSnapshot().flow.generation;
      }}
      onLogout={() => {
        void logout();
      }}
    />
  );
}
