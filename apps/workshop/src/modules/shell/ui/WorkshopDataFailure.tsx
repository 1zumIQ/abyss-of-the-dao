'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  workshopDataFailureKind,
  WorkshopDataError,
  type WorkshopDataFailureKind,
} from '@/modules/client-data';

import { StatePanel } from './StatePanel';
import { RefreshActionButton } from './RefreshActionButton';
import { WorkshopLoginAction } from './WorkshopLoginAction';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { WorkshopFailureDetails } from './WorkshopFailureDetails';

type ReconciliationState =
  | 'checking'
  | 'mismatch'
  | 'session-unavailable'
  | 'unauthenticated';

export type WorkshopDataFailureProps = Readonly<{
  error: unknown;
  forbiddenActions?: ReactNode;
  forbiddenDescription: string;
  forbiddenTitle: string;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
  scopeLabel: string;
}>;

type FailureCopy = Readonly<{
  title: string;
  description: string;
}>;

function WorkshopAuthenticationFailure({
  onRetry,
  returnTo,
  scopeLabel,
}: Pick<WorkshopDataFailureProps, 'onRetry' | 'returnTo' | 'scopeLabel'>) {
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const retryRef = useRef(onRetry);
  const attemptedRef = useRef(false);
  const [reconciliation, setReconciliation] =
    useState<ReconciliationState>('checking');

  useEffect(() => {
    retryRef.current = onRetry;
  }, [onRetry]);

  useEffect(() => {
    if (snapshot.status !== 'authenticated' || attemptedRef.current) return;
    attemptedRef.current = true;
    let active = true;
    void facade.loadSession({ force: true }).then(async (result) => {
      if (!active) return;
      if (result.kind === 'unauthenticated') {
        setReconciliation('unauthenticated');
        return;
      }
      if (result.kind !== 'authenticated') {
        setReconciliation('session-unavailable');
        return;
      }
      try {
        await retryRef.current();
      } catch {
        // The visible state below owns recovery; response detail stays private.
      }
      if (active) setReconciliation('mismatch');
    }).catch(() => {
      if (active) setReconciliation('session-unavailable');
    });
    return () => {
      active = false;
    };
  }, [facade, snapshot.status]);

  const unauthenticated = snapshot.status === 'unauthenticated'
    || reconciliation === 'unauthenticated';
  let title: string;
  let description: string;
  let action: ReactNode;

  if (unauthenticated) {
    title = `登录后继续访问${scopeLabel}`;
    description = `${scopeLabel}使用与 Wiki 相同的 Discord 登录会话。`;
    action = (
      <WorkshopLoginAction
        className="c-button c-button--outline c-button--lg"
        returnTo={returnTo}
      />
    );
  } else if (reconciliation === 'mismatch') {
    title = '登录状态未同步';
    description = '浏览器仍显示已连接，但服务端没有接受这次会话。请重新读取；若问题持续存在，请重新登录。';
    action = (
      <>
        <RefreshActionButton
          label="重新读取"
          onClick={onRetry}
          presentation="label"
        />
        <WorkshopLoginAction
          className="c-button c-button--outline"
          returnTo={returnTo}
        >
          重新登录
        </WorkshopLoginAction>
      </>
    );
  } else if (
    snapshot.status === 'error'
    || reconciliation === 'session-unavailable'
  ) {
    title = '暂时无法确认登录状态';
    description = '登录服务暂时没有返回可用结果，请稍后重新核验。';
    action = (
      <RefreshActionButton
        label="重新读取"
        onClick={onRetry}
        presentation="label"
      />
    );
  } else {
    title = '正在确认登录状态';
    description = '正在核对浏览器会话与私有数据权限。';
    action = null;
  }

  return (
    <StatePanel
      eyebrow={scopeLabel}
      title={title}
      description={description}
      action={action}
    />
  );
}

function copyFor(kind: Exclude<
  WorkshopDataFailureKind,
  'authentication' | 'forbidden' | 'not_found'
>, scopeLabel: string): FailureCopy {
  switch (kind) {
    case 'network':
      return {
        title: `暂时无法连接${scopeLabel}`,
        description: '请检查网络连接后重新读取。尚未对服务器数据执行任何修改。',
      };
    case 'rate_limited':
      return {
        title: '请求过于频繁',
        description: '请稍等片刻再重新读取。',
      };
    case 'contract':
      return {
        title: `${scopeLabel}需要刷新`,
        description: '当前页面无法识别服务器返回的数据，请刷新页面后重试。',
      };
    case 'unavailable':
      return {
        title: `${scopeLabel}暂时不可用`,
        description: '服务暂时没有返回可用数据，请稍后重新读取。',
      };
    case 'unexpected':
      return {
        title: `${scopeLabel}暂时不可用`,
        description: '页面遇到了意外问题，请重新读取。',
      };
  }
}

export function WorkshopDataFailure({
  error,
  forbiddenActions,
  forbiddenDescription,
  forbiddenTitle,
  onRetry,
  returnTo,
  scopeLabel,
}: WorkshopDataFailureProps) {
  const kind = workshopDataFailureKind(error);
  let title: string;
  let description: string;
  let action: ReactNode;

  if (kind === 'authentication') {
    return (
      <div aria-live="polite" role="alert">
        <WorkshopAuthenticationFailure
          onRetry={onRetry}
          returnTo={returnTo}
          scopeLabel={scopeLabel}
        />
        {error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
      </div>
    );
  } else if (kind === 'forbidden') {
    title = forbiddenTitle;
    description = forbiddenDescription;
    action = forbiddenActions ?? null;
  } else {
    const copy = copyFor(
      kind === 'not_found' ? 'unexpected' : kind,
      scopeLabel,
    );
    title = copy.title;
    description = copy.description;
    action = (
      <RefreshActionButton
        label="重新读取"
        onClick={onRetry}
        presentation="label"
      />
    );
  }

  return (
    <div aria-live="polite" role="alert">
      <StatePanel
        eyebrow={scopeLabel}
        title={title}
        description={description}
        action={action}
      />
      {error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
    </div>
  );
}
