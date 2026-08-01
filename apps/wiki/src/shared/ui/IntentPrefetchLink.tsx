'use client';

import {
  useCallback,
  useRef,
  useState,
} from 'react';
import { IntentLink, type IntentLinkProps } from './IntentLink';

type IntentPrefetchLinkProps = Omit<IntentLinkProps, 'onIntent' | 'prefetch'> & {
  onIntentPrefetch?: () => void;
};

function intentTargetKey(href: IntentLinkProps['href']): string {
  return typeof href === 'string' ? `string:${href}` : `object:${JSON.stringify(href)}`;
}

export function IntentPrefetchLink({
  href,
  onIntentPrefetch,
  ...props
}: IntentPrefetchLinkProps) {
  const targetKey = intentTargetKey(href);
  const activatedTargetRef = useRef<string | null>(null);
  const [activatedTarget, setActivatedTarget] = useState<string | null>(null);
  const enablePrefetch = useCallback(() => {
    if (activatedTargetRef.current === targetKey) return;
    activatedTargetRef.current = targetKey;
    setActivatedTarget(targetKey);
    onIntentPrefetch?.();
  }, [onIntentPrefetch, targetKey]);

  return (
    <IntentLink
      {...props}
      href={href}
      prefetch={activatedTarget === targetKey ? null : false}
      onIntent={enablePrefetch}
    />
  );
}
