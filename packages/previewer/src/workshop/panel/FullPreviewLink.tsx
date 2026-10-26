'use client';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';


import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { Workflow } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

export function FullPreviewLink() {
  const t = useTranslations(localPreviewMessages);
  return (
    <Button asChild size="icon" variant="outline">
      <NavigationLink aria-label={t("view_full_preview")} title={t("view_full_preview")} href={publicPageRoute('/workshop/configurations')}>
        <Workflow aria-hidden="true" />
      </NavigationLink>
    </Button>
  );
}
