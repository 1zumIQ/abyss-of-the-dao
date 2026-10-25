'use client';
import { PanelRightOpen } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';
import { WorkshopSideDrawerTrigger } from '@/modules/shell/ui/WorkshopOverlay';

export function ReviewWorkspaceTrigger({
  label,
  onOpen,
}: Readonly<{
  label: string;
  onOpen(): void;
}>) {
  return (
    <WorkshopSideDrawerTrigger
      render={(
        <Button
          aria-label={label}
          className="c-review-workspace__trigger c-review-workspace__trigger--dock"
          onClick={onOpen}
          size="lg"
          type="button"
        >
          <PanelRightOpen aria-hidden="true" data-icon="inline-start" />
          <span className="c-review-workspace__trigger-label">{label}</span>
        </Button>
      )}
    />
  );
}
