'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';


import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

import { Workflow } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

import {
  NavigationLink,
} from '@/modules/shell/ui/NavigationLink';

export function WorkshopPreviewFullPreviewLink() {
  const t = useTranslations(localPreviewMessages);
  return (
    <Button asChild size="icon" variant="outline">
      <NavigationLink aria-label={t("view_full_preview")} title={t("view_full_preview")} href={publicPageRoute('/workshop/configurations')}>
        <Workflow aria-hidden="true" />
      </NavigationLink>
    </Button>
  );
}
