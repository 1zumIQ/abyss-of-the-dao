'use client';

import { Workflow } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';

export function WorkshopPreviewFullPreviewLink() {
  return (
    <Button asChild size="icon" variant="outline">
      <WorkshopNavigationLink aria-label="查看完整预览" title="查看完整预览" href="/workshop/configurations">
        <Workflow aria-hidden="true" />
      </WorkshopNavigationLink>
    </Button>
  );
}
