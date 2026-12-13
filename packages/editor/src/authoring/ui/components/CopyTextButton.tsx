'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import * as Effect from 'effect/Effect';
import { type ComponentProps, useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const COPIED_FEEDBACK = '1600 millis';

export interface CopyTextButtonProps
  extends Pick<ComponentProps<typeof Button>, 'className' | 'size' | 'variant'> {
  label: string;
  value: string;
}

/** Compact copy control with transient success feedback. */
export function CopyTextButton({
  className,
  label,
  size = 'icon-sm',
  value,
  variant = 'ghost',
}: CopyTextButtonProps) {
  const translateCopy = useTranslations(messages);
  const [copied, setCopied] = useState(false);
  /** Successful copies; each one shows the feedback for its full duration. */
  const [copies, setCopies] = useState(0);

  useScopedEffect(() => copied
    ? Effect.sleep(COPIED_FEEDBACK).pipe(Effect.andThen(Effect.sync(() => setCopied(false))))
    : Effect.void, [copied, copies]);

  const copy = () => runPromise(Effect.gen(function* () {
    const result = yield* awaitPort(writeClipboardText(value, { operation: 'copy-text' }));
    // Leave the UI unchanged when every copy method fails; adjacent text can still be selected and copied.
    if (!result.ok) return;
    setCopied(true);
    setCopies((count) => count + 1);
  }));

  const accessibleLabel = copied ? translateCopy("copytextbutton.copied") : label;

  return (
    <Button
      type="button"
      className={className}
      size={size}
      variant={variant}
      aria-label={accessibleLabel}
      title={accessibleLabel}
      onClick={() => void copy()}
    >
      {copied ? (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 8.5 6.5 12 13 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="5"
            y="5"
            width="9"
            height="9"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      )}
    </Button>
  );
}
