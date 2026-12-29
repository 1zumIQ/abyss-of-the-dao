import { Suspense } from 'react';

import {
  ConsumerMissingContent,
} from '@daoyuan/registry/ui/client/ConsumerMissingContent';
import {
  ConsumerNotFoundRecovery,
} from '@daoyuan/registry/ui/client/ConsumerNotFoundRecovery';

export default function ConsumerNotFoundPage() {
  return (
    <Suspense fallback={<ConsumerMissingContent />}>
      <ConsumerNotFoundRecovery />
    </Suspense>
  );
}
