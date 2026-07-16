'use client';

import {
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  CircleCheck,
  ExternalLink,
  LoaderCircle,
  LogIn,
  LogOut,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type {
  AuthPromptState,
  AuthSessionResponse,
  AuthStatus,
} from '@/modules/auth/contracts';

type DialogRootProps = {
  children?: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
};

type DialogContentProps = {
  children?: ReactNode;
  'aria-describedby'?: string;
  className?: string;
  'data-daoyuan-auth-prompt'?: string;
  onBackdropClick?(): void;
};

type DialogTitleProps = {
  children?: ReactNode;
};

export type AuthDialogPrimitives = {
  Dialog: ComponentType<DialogRootProps>;
  DialogContent: ComponentType<DialogContentProps>;
  DialogTitle: ComponentType<DialogTitleProps>;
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
  primitives,
  open,
  onOpenChange,
  status,
  session,
  error,
  accountSupplement,
  disconnectedDescription,
  onLogin,
  onLogout,
}: {
  primitives: AuthDialogPrimitives;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: AuthStatus;
  session?: Extract<AuthSessionResponse, { authenticated: true }>;
  error?: string;
  accountSupplement?: ReactNode;
  disconnectedDescription: ReactNode;
  onLogin: () => void;
  onLogout: () => void;
}) {
  const { Dialog, DialogContent, DialogTitle } = primitives;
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
                {accountSupplement}
                <DiscordDisclosure />
                <button type="button" className="c-auth-button c-auth-button--secondary" onClick={onLogout}>
                  <LogOut aria-hidden="true" />
                  退出登录
                </button>
              </div>
            ) : (
              <div className="c-settings-account c-settings-account--disconnected">
                <p>{disconnectedDescription}</p>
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
  primitives,
  state,
  title,
  onOpenChange,
  onLogin,
}: {
  primitives: AuthDialogPrimitives;
  state: AuthPromptState;
  title: ReactNode;
  onOpenChange: (open: boolean) => void;
  onLogin: () => void;
}) {
  const { Dialog, DialogContent, DialogTitle } = primitives;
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
