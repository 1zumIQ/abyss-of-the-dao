'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { IconSwap } from '@daoyuan/ui/icon-swap';
import * as Effect from 'effect/Effect';
import { Check, Copy } from 'lucide-react';
import { type ComponentProps, useState } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const COPIED_FEEDBACK_MILLISECONDS = 1600;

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
  /** Each successful copy shows the feedback for its full duration. */
  const resetCopied = useTimerSlot();

  const copy = () => runPromise(Effect.gen(function* () {
    const result = yield* awaitPort(writeClipboardText(value, { operation: 'copy-text' }));
    // Leave the UI unchanged when every copy method fails; adjacent text can still be selected and copied.
    if (!result.ok) return;
    setCopied(true);
    resetCopied.arm(COPIED_FEEDBACK_MILLISECONDS, () => setCopied(false));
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
