import { Suspense } from 'react';

import {
  ConsumerMissingContent,
} from '@/modules/registry/ui/client/ConsumerMissingContent';
import {
  WorkshopPreviewConsumerNotFoundRecovery,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerNotFoundRecovery';

export default function ConsumerNotFoundPage() {
  return (
    <Suspense fallback={<ConsumerMissingContent />}>
      <WorkshopPreviewConsumerNotFoundRecovery />
    </Suspense>
  );
}
