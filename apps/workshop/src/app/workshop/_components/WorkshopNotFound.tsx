'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { Button } from '@daoyuan/ui/button';
import { FileQuestion } from 'lucide-react';
import Link from 'next/link';

import { StatePanel } from '@/modules/shell/static-ui';

export default function WorkshopNotFound() {
  const translateCopy = useTranslations(messages);
  return (
    <StatePanel
      icon={<FileQuestion strokeWidth={1.5} />}
      title={translateCopy("noPublicContentHere")}
      description={translateCopy("thisPackageVersionOrPublisherMayNotExistOr")}
      action={(
        <Button asChild>
          <Link href={publicPageRoute('/workshop')}>{translateCopy('returnToPublicDirectory')}</Link>
        </Button>
      )}
    />
  );
}
