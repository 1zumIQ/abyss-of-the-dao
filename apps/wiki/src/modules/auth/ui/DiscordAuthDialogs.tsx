'use client';

import type { ComponentType, ReactNode } from 'react';
import {
  ExternalLink,
  LogIn,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { AuthPromptState } from '@daoyuan/auth/contracts';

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

export function AuthPromptDialog({
  primitives,
  loginReady,
  state,
  title,
  onOpenChange,
  onLogin,
}: {
  primitives: AuthDialogPrimitives;
  loginReady: boolean;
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
        {loginReady ? <DiscordLoginButton onClick={onLogin} /> : null}
      </DialogContent>
    </Dialog>
  );
}
