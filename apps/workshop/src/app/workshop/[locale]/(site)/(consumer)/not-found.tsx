import { Suspense } from 'react';

import {
  ConsumerMissingContent,
} from '@/modules/registry/ui/client/ConsumerMissingContent';
import {
  ConsumerNotFoundRecovery,
} from '@/modules/registry/ui/client/ConsumerNotFoundRecovery';

export default function ConsumerNotFoundPage() {
  return (
    <Suspense fallback={<ConsumerMissingContent />}>
      <ConsumerNotFoundRecovery />
    </Suspense>
  );
}
