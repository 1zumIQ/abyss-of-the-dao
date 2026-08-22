import { ArrowLeft } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

export interface EditorBackButtonProps {
  className: string;
  onClick: () => void;
}

/** Callback-based return action for nested Authoring editor details. */
export function EditorBackButton({
  className,
  onClick,
}: EditorBackButtonProps) {
  return (
    <Button
      className={className}
      onClick={onClick}
      size="sm"
      type="button"
      variant="ghost"
    >
      <ArrowLeft aria-hidden="true" data-icon="inline-start" />
      返回
    </Button>
  );
}
