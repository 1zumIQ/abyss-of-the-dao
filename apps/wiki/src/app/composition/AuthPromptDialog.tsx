'use client';

import {
  getDiscordLoginDisclosure,
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import type { AuthDialogsRenderProps } from '@daoyuan/auth/wiki/client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import { useState, type ReactNode } from 'react';
import {
  ExternalLink,
  LogIn,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { authPromptMessages } from './auth-prompt-messages';
import { chromeMessages } from './chrome-messages';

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
  const t = useTranslations(authPromptMessages);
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

function AuthPromptLoginAction({
  onLegalAcceptedChange,
  onLogin,
}: Pick<AuthDialogsRenderProps['prompt'], 'onLegalAcceptedChange' | 'onLogin'>) {
  const { locale } = useLocale();
  const [legalAccepted, setLegalAccepted] = useState(false);

  return (
    <>
      <LegalConsent
        checked={legalAccepted}
        document={getDaoyuanWikiLegalDocument(locale)}
        version={DAOYUAN_WIKI_LEGAL_VERSION}
        onCheckedChange={(accepted) => {
          setLegalAccepted(accepted);
          onLegalAcceptedChange(accepted);
        }}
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

/** The Wiki's sign-in prompt: consent, the Discord login action and the flow's status. */
export default function AuthPromptDialog({
  loginPending,
  continuation,
  onContinueLogin,
  state,
  title,
  onOpenChange,
  onLegalAcceptedChange,
  onLogin,
}: Omit<AuthDialogsRenderProps['prompt'], 'consumerPolicyId'> & { title: ReactNode }) {
  const t = useTranslations(authPromptMessages);
  const chrome = useTranslations(chromeMessages);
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
            {continuation === 'authorize' ? chrome('continueLogin') : chrome('continueAfterAuthorization')}
          </button>
        ) : null}
        {state.open && !continuation && !loginPending ? (
          <AuthPromptLoginAction onLegalAcceptedChange={onLegalAcceptedChange} onLogin={onLogin} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
