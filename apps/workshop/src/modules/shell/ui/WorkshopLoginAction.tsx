'use client';

import type {
  AuthTerminalPresentation,
  BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENTS,
  DAOYUAN_WIKI_LEGAL_VERSION,
} from '@daoyuan/auth/contracts';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

export type WorkshopLoginActionProps = Readonly<{
  children?: ReactNode;
  className?: string;
  returnTo: string;
}>;

const pendingPhases = new Set([
  'probing',
  'authorizing',
  'waiting-result',
  'establishing-session',
  'verifying-session',
]);

function presentationFor(
  result: BrowserAuthLoginResult,
): AuthTerminalPresentation | undefined {
  return result.kind === 'failure' || result.kind === 'user-cancelled'
    ? result.presentation
    : undefined;
}

export function WorkshopLoginAction({
  children = '使用 Discord 登录',
  className,
  returnTo,
}: WorkshopLoginActionProps) {
  const router = useRouter();
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [presentation, setPresentation] = useState<AuthTerminalPresentation>();
  const [legalAccepted, setLegalAccepted] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const pending = pendingPhases.has(snapshot.flow.phase);

  useEffect(() => facade.subscribeLoginResults((result) => {
    if (result.kind === 'authenticated') {
      setPresentation(undefined);
      setLegalAccepted(false);
      router.refresh();
      return;
    }
    setPresentation(presentationFor(result));
  }), [facade, router]);

  return (
    <>
      <LegalConsent
        checked={legalAccepted}
        disabled={pending}
        documents={DAOYUAN_WIKI_LEGAL_DOCUMENTS}
        version={DAOYUAN_WIKI_LEGAL_VERSION}
        onCheckedChange={setLegalAccepted}
      />
      <button
        aria-busy={pending || undefined}
        className={className}
        disabled={pending || !legalAccepted}
        type="button"
        onClick={() => {
          if (!legalAccepted) return;
          setPresentation(undefined);
          setLegalAccepted(false);
          facade.startLogin('prompt', { returnTo: safeReturnTo });
        }}
      >
        {pending ? '正在连接 Discord' : children}
      </button>
      {presentation ? (
        <p className="c-settings-account__error" role="alert">
          {presentation.message}
        </p>
      ) : null}
      {presentation?.actions.includes('open-top-level-workshop') ? (
        <a
          className={className}
          href={safeReturnTo}
          target="_blank"
          rel="noopener noreferrer"
        >
          在顶层打开当前 Workshop 页面
        </a>
      ) : null}
    </>
  );
}
