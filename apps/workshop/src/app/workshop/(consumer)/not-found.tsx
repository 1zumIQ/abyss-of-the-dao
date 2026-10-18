import { Suspense } from 'react';

import {
  ConsumerMissingContent,
} from '@/modules/registry/ui/client/ConsumerMissingContent';
import {
  WorkshopPreviewConsumerNotFoundRecovery,
} from '@/modules/local-preview/ui/session/WorkshopPreviewRegistryPages';

export default function ConsumerNotFoundPage() {
  return (
    <Suspense fallback={<ConsumerMissingContent />}>
      <WorkshopPreviewConsumerNotFoundRecovery />
    </Suspense>
  );
}
