'use client';

import {
  type AuthRecoveryAction,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_VERSION,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  AccountSettingsDialog,
  type AccountSettingsDialogProps,
} from '@daoyuan/ui/account-settings-dialog';
import {
  useCallback,
  useEffect,
  useState,
} from 'react';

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
  const [recoveryActions, setRecoveryActions] = useState<
    readonly AuthRecoveryAction[]
  >([]);
  const [logoutPending, setLogoutPending] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);

  const applyFailure = useCallback((
    result: Extract<BrowserAuthLoginResult, { kind: 'failure' }>,
  ) => {
    setError(result.presentation.message);
    setRecoveryActions(result.presentation.actions);
  }, []);

  useEffect(() => {
    return facade.subscribeLoginResults((result) => {
      switch (result.kind) {
        case 'authenticated':
          setError(undefined);
          setRecoveryActions([]);
          if (consumerPolicyId) onConsumerAuthorized?.();
          return;
        case 'authorized':
          if (result.authorization.consumerPolicyId !== consumerPolicyId) return;
          setError(undefined);
          setRecoveryActions([]);
          onConsumerAuthorized?.();
          return;
        case 'failure':
          applyFailure(result);
          return;
        case 'user-cancelled':
          setError(result.presentation.message);
          setRecoveryActions(result.presentation.actions);
          return;
        case 'redirected':
          return;
      }
    });
  }, [
    applyFailure,
    consumerPolicyId,
    facade,
    onConsumerAuthorized,
  ]);

  useEffect(() => {
    let active = true;
    if (!open) {
      facade.cancelLogin();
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
        setRecoveryActions(result.presentation.actions);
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

  async function logout(): Promise<void> {
    setLogoutPending(true);
    setError(undefined);
    setRecoveryActions([]);
    const result = await facade.logout();
    if (result.kind === 'failure') {
      setError(result.presentation.message);
      setRecoveryActions(result.presentation.actions);
    }
    setLogoutPending(false);
  }

  const session = snapshot.session;
  const showTopLevelRecovery = recoveryActions.includes('open-top-level-workshop');

  return (
    <AccountSettingsDialog
      classNames={WORKSHOP_MODAL_CHROME_CLASSES}
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) facade.cancelLogin();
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
      disconnectedDescription={consumerPolicyId
        ? '重新登录 Discord 后即可继续下载并应用所选 Workshop 内容。'
        : '登录 Discord 后即可创建 MOD、编辑草稿并跟踪审核与发布进度。'}
      privacyDescription="使用 Discord 登录时，道渊 WIKI 与 Workshop 只获取账户标识、昵称和头像，用于确认和展示你的账户；不会获取你的密码或服务器列表。"
      error={error}
      errorAction={showTopLevelRecovery ? (
        <a
          className="c-settings-account__action c-settings-account__action--primary"
          href={safeReturnTo}
          target="_blank"
          rel="noopener noreferrer"
        >
          在顶层打开当前 Workshop 页面
        </a>
      ) : undefined}
      logoutPending={logoutPending}
      onLogin={() => {
        setError(undefined);
        setRecoveryActions([]);
        if (consumerPolicyId) {
          facade.startConsumerLogin(consumerPolicyId, {
            returnTo: safeReturnTo,
          });
          return;
        }
        facade.startLogin('settings', { returnTo: safeReturnTo });
      }}
      onLogout={() => {
        void logout();
      }}
    />
  );
}
