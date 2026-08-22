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
  const progressLabel = `已显示 ${displayed}，共 ${total}`;
  return (
    <Button
      aria-label={pending
        ? `正在载入更多问题，${progressLabel}`
        : `载入更多问题，${progressLabel}`}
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
      {pending ? '载入中' : '载入更多'}
      <span aria-hidden="true">{displayed} / {total}</span>
    </Button>
  );
}
