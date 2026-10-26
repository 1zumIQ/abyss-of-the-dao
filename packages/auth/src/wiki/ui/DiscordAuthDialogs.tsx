'use client';

import {
  getDiscordLoginDisclosure,
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  type AuthPromptState,
} from '@daoyuan/auth/contracts';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { authUiMessages } from './messages';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import {
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  ExternalLink,
  LogIn,
  ShieldCheck,
  UserRound,
} from 'lucide-react';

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
  const { locale } = useLocale();
  return (
    <div className="c-auth-disclosure">
      <ShieldCheck aria-hidden="true" />
      <p>{getDiscordLoginDisclosure(locale)}</p>
    </div>
  );
}

function DiscordLoginButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  const t = useTranslations(authUiMessages);
  return (
    <button
      type="button"
      className="c-auth-button c-auth-button--discord"
      disabled={disabled}
      onClick={onClick}
    >
      <LogIn aria-hidden="true" />
      {t('loginDiscord')}
      <ExternalLink aria-hidden="true" />
    </button>
  );
}

function AuthPromptLoginAction({ onLogin }: { onLogin: () => void }) {
  const { locale } = useLocale();
  const [legalAccepted, setLegalAccepted] = useState(false);

  return (
    <>
      <LegalConsent
        checked={legalAccepted}
        document={getDaoyuanWikiLegalDocument(locale)}
        version={DAOYUAN_WIKI_LEGAL_VERSION}
        onCheckedChange={setLegalAccepted}
      />
      <DiscordLoginButton
        disabled={!legalAccepted}
        onClick={() => {
          if (!legalAccepted) return;
          setLegalAccepted(false);
          onLogin();
        }}
      />
    </>
  );
}

export function AuthPromptDialog({
  primitives,
  loginPending,
  continuation,
  onContinueLogin,
  state,
  title,
  onOpenChange,
  onLogin,
}: {
  primitives: AuthDialogPrimitives;
  loginPending: boolean;
  continuation?: 'authorize' | 'confirm-session';
  onContinueLogin(): void;
  state: AuthPromptState;
  title: ReactNode;
  onOpenChange: (open: boolean) => void;
  onLogin: () => void;
}) {
  const t = useTranslations(authUiMessages);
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
        {!loginPending && !continuation ? <DiscordDisclosure /> : null}
        <FeedbackStatus
          className="c-auth-prompt__feedback"
          label={t('login')}
          message={state.error || state.notice || (loginPending ? t('signingIn') : undefined)}
          tone={state.error ? 'error' : 'info'}
        >
          {state.error && state.notice ? <p>{state.notice}</p> : null}
        </FeedbackStatus>
        {state.open && continuation ? (
          <button
            type="button"
            className="c-auth-button c-auth-button--discord"
            onClick={onContinueLogin}
          >
            <LogIn aria-hidden="true" />
            {continuation === 'authorize' ? t('continueDiscord') : t('authorizationComplete')}
          </button>
        ) : null}
        {state.open && !continuation && !loginPending ? (
          <AuthPromptLoginAction onLogin={onLogin} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
