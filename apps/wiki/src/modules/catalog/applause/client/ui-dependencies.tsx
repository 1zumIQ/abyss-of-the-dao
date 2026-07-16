'use client';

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
          'c-character-action-button',
          `c-character-action-button--${actionSize}`,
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
