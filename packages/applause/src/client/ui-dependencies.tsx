'use client';

import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import {
  createContext,
  forwardRef,
  useContext,
  type ButtonHTMLAttributes,
  type ComponentType,
  type RefAttributes,
} from 'react';

export type ApplauseActionButtonSize = 'standard' | 'compact';

export type ApplauseActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement>
  & RefAttributes<HTMLButtonElement>
  & { actionSize?: ApplauseActionButtonSize };

export type ApplauseActionButtonComponent = ComponentType<ApplauseActionButtonProps>;

export const FallbackApplauseActionButton = forwardRef<
  HTMLButtonElement,
  ApplauseActionButtonProps
>(
  function FallbackActionButton({ actionSize = 'standard', className, type = 'button', ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={[
          'c-icon-button',
          actionSize === 'compact' && 'c-icon-button--compact',
          className,
        ].filter(Boolean).join(' ')}
        {...props}
      />
    );
  },
);

const ApplauseActionButtonContext = createContext<ApplauseActionButtonComponent>(
  FallbackApplauseActionButton,
);

export const ApplauseActionButtonProvider = ApplauseActionButtonContext.Provider;

export function useApplauseActionButton(): ApplauseActionButtonComponent {
  return useContext(ApplauseActionButtonContext);
}

/**
 * Authentication state the composing App supplies to Applause triggers. A
 * session or an Applause consumer authorization grants writes directly;
 * otherwise `requireConsumer` starts or joins the App's consumer flow.
 */
export type ApplauseAuthorizationSource = Readonly<{
  session?: unknown;
  consumerAuthorizations: readonly Readonly<{ consumerPolicyId: ConsumerPolicyId }>[];
  requireConsumer(consumerPolicyId: ConsumerPolicyId): boolean | Promise<boolean>;
}>;

// Isolated render helpers can omit the App binding. Their business capability
// remains the write authority in that fallback.
const ApplauseAuthorizationContext = createContext<ApplauseAuthorizationSource>({
  consumerAuthorizations: [],
  requireConsumer: () => true,
});

export const ApplauseAuthorizationProvider = ApplauseAuthorizationContext.Provider;

export function useApplauseAuthorizationSource(): ApplauseAuthorizationSource {
  return useContext(ApplauseAuthorizationContext);
}
