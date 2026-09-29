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
  AccountSettingsDialog,
  type AccountSettingsDialogProps,
} from '@daoyuan/ui/account-settings-dialog';
import { Button } from '@daoyuan/ui/button';
import { CircleCheck, ShieldAlert } from 'lucide-react';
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
  const descriptionId = useId();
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">错误报告</h2>
        <p id={descriptionId} className="text-sm text-muted-foreground">
          默认关闭。开启后，道渊会自动尝试接收错误的名称、文字、发生位置和关联原因。这些信息可能包含你在酒馆中的角色、世界书或正则规则等私人内容。关闭后不再发送新的错误报告。
        </p>
        <p className="text-sm text-muted-foreground">
          此选择只影响你正在使用的这个浏览器中的工坊页面和嵌入页面。换设备或在别的酒馆里使用，需要重新选择。网站自身的运行问题仍可能由道渊记录。
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="font-medium">自动发送错误报告</span>
        <Button
          type="button"
          variant="outline"
          role="switch"
          aria-label="自动发送错误报告"
          aria-describedby={descriptionId}
          aria-checked={preference.enabled}
          disabled={!reportingAvailable && !preference.enabled}
          onClick={() => {
            const enabled = !preference.enabled;
            if (writeWorkshopErrorReportingPreference(enabled) && enabled) {
              loadWorkshopBrowserObservability(
                process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
                process.env.NEXT_PUBLIC_SENTRY_DSN,
              );
            }
            setPreference(readWorkshopErrorReportingPreference());
          }}
        >
          {preference.enabled ? '已开启' : '已关闭'}
        </Button>
      </div>
      {!reportingAvailable ? (
        <p role="status" className="text-sm text-muted-foreground">
          当前无法发送错误报告。你仍可在浏览器中查看错误信息。
        </p>
      ) : null}
      {!preference.storageAvailable ? (
        <p role="alert" className="text-sm text-destructive">
          无法保存你的选择。这个页面已暂停发送错误报告；再次打开前请重试确认。
        </p>
      ) : null}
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
          if (consumerPolicyId) onConsumerAuthorized?.();
          return;
        case 'authorized':
          if (result.authorization.consumerPolicyId !== consumerPolicyId) return;
          setError(undefined);
          setLogoutFailed(false);
          onConsumerAuthorized?.();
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
    consumerPolicyId,
    facade,
    onConsumerAuthorized,
  ]);

  useEffect(() => {
    let active = true;
    if (!open) {
      return () => {
        active = false;
      };
    }
    void facade.loadSession().then((result) => {
      if (!active) return;
      if (result.kind === 'authenticated') {
        if (consumerPolicyId) onConsumerAuthorized?.();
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
    consumerPolicyId,
    facade,
    onConsumerAuthorized,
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
        label: '错误报告',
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
      disconnectedDescription={hasDownloadAuthorization ? (
        <span className="flex flex-col gap-4">
          <span className="flex flex-col items-start gap-3 rounded-xl border border-[var(--success)] bg-[var(--success-soft)] p-4 text-foreground">
            <span role="status" className="flex items-start gap-3">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-[var(--success)]" />
              <span className="flex flex-col gap-1">
                <strong className="text-base font-semibold">已授权 Workshop 下载</strong>
                <span className="text-sm">仅用于下载并应用内容。</span>
              </span>
            </span>
            <Button type="button" variant="outline" disabled={logoutPending} onClick={() => { void logout(); }}>
              {logoutPending ? '正在退出授权' : '退出授权'}
            </Button>
          </span>
          <span>登录 Discord 后即可创建 MOD、编辑草稿并跟踪审核与发布进度。</span>
        </span>
      ) : consumerPolicyId
        ? '重新登录 Discord 后即可继续下载并应用所选 Workshop 内容。'
        : '登录 Discord 后即可创建 MOD、编辑草稿并跟踪审核与发布进度。'}
      privacyDescription={`${DAOYUAN_DISCORD_LOGIN_DISCLOSURE} 发布作品后，Discord 昵称和头像会公开展示；头像由 Discord CDN 提供，地址包含你的 Discord 用户 ID。`}
      error={error}
      errorAction={logoutFailed ? (
        <Button type="button" variant="outline" disabled={logoutPending} onClick={() => { void logout(); }}>
          {session ? '重试退出登录' : '重试退出授权'}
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
      onLogin={() => {
        setError(undefined);
        setLogoutFailed(false);
        if (consumerPolicyId) {
          facade.startConsumerLogin(consumerPolicyId, {
            returnTo: safeReturnTo,
          });
        } else {
          facade.startLogin('settings', { returnTo: safeReturnTo });
        }
        loginGeneration.current = facade.getSnapshot().flow.generation;
      }}
      onLogout={() => {
        void logout();
      }}
    />
  );
}
