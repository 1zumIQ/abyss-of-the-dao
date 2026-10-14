'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/messages';
import { ChevronDown } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';

export interface LoadMoreFindingsButtonProps {
  displayed: number;
  total: number;
  pending: boolean;
  onLoad: () => void;
}

/** Shared validation-findings pagination action with a stable accessible name. */
export function LoadMoreFindingsButton({
  displayed,
  total,
  pending,
  onLoad,
}: LoadMoreFindingsButtonProps) {
  const translateCopy = useTranslations(messages);
  const progressLabel = translateCopy("loadmorefindingsbutton.showingOf", { value1: String(displayed), value2: String(total) });
  return (
    <Button
      aria-label={pending
        ? translateCopy("loadmorefindingsbutton.loadingMoreIssues", { value1: String(progressLabel) })
        : translateCopy("loadmorefindingsbutton.loadMoreIssues", { value1: String(progressLabel) })}
      disabled={pending}
      onClick={onLoad}
      size="sm"
      type="button"
      variant="outline"
    >
      {pending ? (
        <LoadingIcon data-icon="inline-start" />
      ) : (
        <ChevronDown aria-hidden="true" data-icon="inline-start" />
      )}
      {pending ? translateCopy("loadmorefindingsbutton.loading") : translateCopy("loadmorefindingsbutton.loadMore")}
      <span aria-hidden="true">{displayed} / {total}</span>
    </Button>
  );
}
