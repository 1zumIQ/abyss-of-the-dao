'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { IconSwap } from '@daoyuan/ui/icon-swap';
import * as Effect from 'effect/Effect';
import { Check, Copy } from 'lucide-react';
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
      <IconSwap current={copied ? 'copied' : 'idle'} icons={{ idle: <Copy />, copied: <Check /> }} />
    </Button>
  );
}
