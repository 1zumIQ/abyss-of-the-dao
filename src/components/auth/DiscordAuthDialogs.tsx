'use client';

import { useState } from 'react';
import {
  CircleCheck,
  ExternalLink,
  LoaderCircle,
  LogIn,
  LogOut,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { AuthSessionResponse, AuthStatus } from '../../auth/contracts';
import { useApplauseQuota } from '../ApplauseProvider';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '../ui/dialog';

export type AuthPromptState = {
  open: boolean;
  reason: 'required' | 'expired';
  error?: string;
  notice?: string;
};

function DiscordDisclosure() {
  return (
    <div className="c-auth-disclosure">
      <ShieldCheck aria-hidden="true" />
      <p>道渊 WIKI 只使用 Discord 的基础资料确认你的账户。</p>
    </div>
  );
}

function DiscordLoginButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="c-auth-button c-auth-button--discord" onClick={onClick}>
      <LogIn aria-hidden="true" />
      使用 Discord 登录
      <ExternalLink aria-hidden="true" />
    </button>
  );
}

function DiscordAvatar({
  src,
  displayName,
  username,
}: {
  src: string | null;
  displayName: string;
  username: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const fallbackLabel = Array.from(displayName.trim() || username.trim() || 'D')[0] ?? 'D';

  return (
    <span className="c-settings-account__avatar-frame">
      {src && !imageFailed ? (
        // The private avatar proxy requires the browser's HttpOnly session.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={`${displayName} 的 Discord 头像`}
          className="c-settings-account__avatar-image"
          decoding="async"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="c-settings-account__avatar-fallback" aria-hidden="true">
          {fallbackLabel}
        </span>
      )}
    </span>
  );
}

export function SettingsDialog({
  open,
  onOpenChange,
  status,
  session,
  error,
  onLogin,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  error?: string;
  onLogin: () => void;
  onLogout: () => void;
}) {
  const quota = useApplauseQuota();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="c-auth-dialog__content--settings"
      >
        <div className="c-settings-dialog__header">
          <DialogTitle>设置</DialogTitle>
        </div>
        <div className="c-settings-dialog__layout">
          <nav className="c-settings-dialog__navigation" aria-label="设置分区">
            <button type="button" className="c-settings-dialog__navigation-item is-active" aria-current="page">
              <UserRound aria-hidden="true" />
              账户
            </button>
          </nav>
          <section className="c-settings-dialog__section" aria-labelledby="settings-account-title">
            <div className="c-settings-dialog__section-heading">
              <div className="c-settings-dialog__section-title">
                <p className="c-settings-dialog__eyebrow">Discord</p>
                <div className="c-settings-dialog__section-title-row">
                  <h2 id="settings-account-title">Discord 账户</h2>
                  {session ? (
                    <span className="c-settings-account__status">
                      <CircleCheck aria-hidden="true" />
                      已连接
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            {status === 'loading' || status === 'unknown' ? (
              <div className="c-auth-loading" role="status">
                <LoaderCircle aria-hidden="true" />
                正在加载账户信息
              </div>
            ) : session ? (
              <div className="c-settings-account">
                <div className="c-settings-account__identity">
                  <DiscordAvatar
                    key={session.sessionKey}
                    src={session.profile.avatarUrl}
                    displayName={session.profile.displayName}
                    username={session.profile.username}
                  />
                  <div>
                    <strong>{session.profile.displayName}</strong>
                    <span>@{session.profile.username}</span>
                  </div>
                </div>
                <div className="c-settings-account__quota">
                  <div>
                    <span>赞数</span>
                    <strong>{quota.state === 'unknown' ? '…' : quota.remaining}</strong>
                  </div>
                  <p>每天 0 点（北京时间）刷新</p>
                </div>
                <DiscordDisclosure />
                <button type="button" className="c-auth-button c-auth-button--secondary" onClick={onLogout}>
                  <LogOut aria-hidden="true" />
                  退出登录
                </button>
              </div>
            ) : (
              <div className="c-settings-account c-settings-account--disconnected">
                <p>登录 Discord 后即可点赞。每日点赞额度会与账户绑定，每天自动刷新。</p>
                <DiscordDisclosure />
                <DiscordLoginButton onClick={onLogin} />
              </div>
            )}
            {error ? <p className="c-auth-error" role="alert">{error}</p> : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AuthPromptDialog({
  state,
  onOpenChange,
  onLogin,
}: {
  state: AuthPromptState;
  onOpenChange: (open: boolean) => void;
  onLogin: () => void;
}) {
  const title = state.reason === 'expired' ? '登录已过期' : '登录后点赞';
  return (
    <Dialog open={state.open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="c-auth-dialog__content--prompt"
        data-daoyuan-auth-prompt="true"
        onBackdropClick={() => onOpenChange(false)}
      >
        <div className="c-auth-prompt__header">
          <div className="c-auth-prompt__icon" aria-hidden="true"><UserRound /></div>
          <DialogTitle>{title}</DialogTitle>
        </div>
        <DiscordDisclosure />
        {state.notice ? <p className="c-auth-notice" role="status">{state.notice}</p> : null}
        {state.error ? <p className="c-auth-error" role="alert">{state.error}</p> : null}
        <DiscordLoginButton onClick={onLogin} />
      </DialogContent>
    </Dialog>
  );
}
