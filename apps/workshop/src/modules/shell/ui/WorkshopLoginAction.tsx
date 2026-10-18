'use client';

import type {
  AuthTerminalPresentation,
  BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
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
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const pending = pendingPhases.has(snapshot.flow.phase);

  useEffect(() => facade.subscribeLoginResults((result) => {
    if (result.kind === 'authenticated') {
      setPresentation(undefined);
      router.refresh();
      return;
    }
    setPresentation(presentationFor(result));
  }), [facade, router]);

  return (
    <>
      <button
        aria-busy={pending || undefined}
        className={className}
        disabled={pending}
        type="button"
        onClick={() => {
          setPresentation(undefined);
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
