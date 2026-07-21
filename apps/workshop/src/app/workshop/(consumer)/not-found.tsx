import { Suspense } from 'react';

import {
  ConsumerMissingContent,
  ConsumerNotFoundRecovery,
} from '@/modules/registry/ui/client';

export default function ConsumerNotFoundPage() {
  return (
    <Suspense fallback={<ConsumerMissingContent />}>
      <ConsumerNotFoundRecovery />
    </Suspense>
  );
}
