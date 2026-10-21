'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/messages';


import { HelpHint } from '@/modules/shell/ui/HelpHint';

/** Text diffs summarize line counts and byte sizes. Review bodies in the submitted content. */
export function TextDiffScopeHint({ label }: Readonly<{ label: string }>) {
  const translateCopy = useTranslations(messages);
  return (
    <HelpHint label={label} size="compact">
      <p>{translateCopy("textdiffscopehint.diffsCountChangesInLinesAndContentSizeOnly")}</p>
    </HelpHint>
  );
}
