'use client';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { Button } from '@daoyuan/ui/button';
import { FileQuestion } from 'lucide-react';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';

import { StatePanel } from '@daoyuan/ui/state-panel';

export default function WorkshopNotFound() {
  const translateCopy = useTranslations(messages);
  return (
    <StatePanel
      icon={<FileQuestion strokeWidth={1.5} />}
      title={translateCopy("noPublicContentHere")}
      description={translateCopy("thisPackageVersionOrPublisherMayNotExistOr")}
      action={(
        <Button asChild>
          <ReturnLink href={publicPageRoute('/workshop')}>{translateCopy('returnToPublicDirectory')}</ReturnLink>
        </Button>
      )}
    />
  );
}
