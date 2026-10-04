'use client';

import {
  isBrowserAuthLoginPending,
  type AuthTerminalPresentation,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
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
  const pending = isBrowserAuthLoginPending(snapshot.flow);
  const consumerConnected = !snapshot.session && snapshot.consumerAuthorizations.some(
    (authorization) => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );
  const loginGeneration = useRef<number | undefined>(undefined);

  useEffect(() => {
    void facade.requireConsumer(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);
  }, [facade]);

  useEffect(() => facade.subscribeLoginResults((result) => {
    if (result.kind === 'authorized') {
      setPresentation(undefined);
      setLegalAccepted(false);
      return;
    }
    if (result.kind === 'authenticated') {
      setPresentation(undefined);
      setLegalAccepted(false);
      router.refresh();
      return;
    }
    setPresentation(presentationFor(result));
  }), [facade, router]);

  useEffect(() => () => {
    if (loginGeneration.current === facade.getSnapshot().flow.generation) {
      facade.cancelLogin();
    }
    loginGeneration.current = undefined;
  }, [facade, safeReturnTo]);

  return (
    <>
      {consumerConnected ? (
        <p role="status">已连接 Discord。此操作需要在浏览器中继续验证登录权限。</p>
      ) : null}
      {!consumerConnected && !pending && !snapshot.flow.continuation ? (
        <LegalConsent
          checked={legalAccepted}
          document={DAOYUAN_WIKI_LEGAL_DOCUMENT}
          version={DAOYUAN_WIKI_LEGAL_VERSION}
          onCheckedChange={setLegalAccepted}
        />
      ) : null}
      {!consumerConnected ? <button
        aria-busy={(pending && !snapshot.flow.continuation) || undefined}
        className={className}
        disabled={!snapshot.flow.continuation && (pending || !legalAccepted)}
        type="button"
        onClick={() => {
          if (snapshot.flow.continuation) {
            facade.continueLogin();
            return;
          }
          if (pending || !legalAccepted) return;
          setPresentation(undefined);
          setLegalAccepted(false);
          facade.startLogin('prompt', {
            returnTo: safeReturnTo,
            consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          });
          loginGeneration.current = facade.getSnapshot().flow.generation;
        }}
      >
        {snapshot.flow.continuation === 'authorize' ? '继续 Discord 登录'
          : snapshot.flow.continuation === 'confirm-session' ? '已完成授权，继续'
            : pending ? '正在连接 Discord' : children}
      </button> : null}
      {pending ? (
        <button
          className="c-button c-button--ghost"
          type="button"
          onClick={() => {
            facade.cancelLogin();
            loginGeneration.current = undefined;
            setLegalAccepted(false);
            setPresentation(undefined);
          }}
        >
          取消登录
        </button>
      ) : null}
      {snapshot.flow.notice ? <p role="status">{snapshot.flow.notice}</p> : null}
      {presentation ? (
        <p className="c-settings-account__error" role="alert">
          {presentation.message}
        </p>
      ) : null}
      {consumerConnected || presentation?.actions.includes('open-top-level-workshop') ? (
        <a
          href={safeReturnTo}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            if (facade.openTopLevelWorkshop(safeReturnTo)) event.preventDefault();
          }}
        >
          在浏览器中继续使用 Workshop
        </a>
      ) : null}
    </>
  );
}
