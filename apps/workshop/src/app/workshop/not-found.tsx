'use client';

import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import { StatePanel } from '@/modules/shell/static-ui';

export default function WorkshopNotFound() {
  const translateCopy = useTranslations(messages);
  return (
    <StatePanel
      title={translateCopy("noPublicContentHere")}
      description={translateCopy("thisPackageVersionOrPublisherMayNotExistOr")}
      action={(
        <Button asChild>
          <Link href="/workshop"><LocalizedMessage messages={messages} messageKey="returnToPublicDirectory" /></Link>
        </Button>
      )}
    />
  );
}
