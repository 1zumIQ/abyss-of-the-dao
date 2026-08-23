'use client';

import { Button } from '@daoyuan/ui/button';

import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';

export function WorkshopPreviewFullPreviewLink() {
  return (
    <Button asChild variant="outline">
      <WorkshopNavigationLink href="/workshop/configurations">
        查看完整预览
      </WorkshopNavigationLink>
    </Button>
  );
}
