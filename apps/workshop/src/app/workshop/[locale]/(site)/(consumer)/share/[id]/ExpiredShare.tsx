'use client';

import { Clock } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { messages } from '@/app/workshop/_lib/application-messages';

export function ExpiredShare() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="l-container">
      <StatePanel
        icon={<Clock strokeWidth={1.5} />}
        title={translateCopy('sharelanding.expiredTitle')}
        description={translateCopy('sharelanding.expiredDescription')}
        action={(
          <Button asChild>
            <IntentPrefetchLink href={publicPageRoute('/workshop')} prefetchMode="full">{translateCopy('returnToPublicDirectory')}</IntentPrefetchLink>
          </Button>
        )}
      />
    </div>
  );
}
