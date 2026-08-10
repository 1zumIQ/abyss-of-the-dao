'use client';

import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';

import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { ConsumerMissingContent } from './ConsumerMissingContent';

const ConsumerExactReleasePage = dynamic(() => (
  import('./ConsumerExactReleasePage').then((module) => (
    module.ConsumerExactReleasePage
  ))
));
const ConsumerPackagePage = dynamic(() => (
  import('./ConsumerPackagePage').then((module) => module.ConsumerPackagePage)
));
const ConsumerPublisherPage = dynamic(() => (
  import('./ConsumerPublisherPage').then((module) => (
    module.ConsumerPublisherPage
  ))
));

function decodedSegment(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function ConsumerNotFoundRecovery({
  actionSlots,
}: Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
}>) {
  const pathname = usePathname() ?? '';
  const searchParams = useSearchParams();
  const segments = pathname.split('/').filter(Boolean);
  if (
    segments.length === 3
    && segments[0] === 'workshop'
    && segments[1] === 'publishers'
  ) {
    const publisherId = decodedSegment(segments[2]);
    if (publisherId !== null) {
      return (
        <ConsumerPublisherPage
          actionSlots={actionSlots}
          cursor={searchParams.get('cursor')}
          initialProjection={null}
          publisherId={publisherId}
        />
      );
    }
  }
  if (
    segments.length === 3
    && segments[0] === 'workshop'
    && segments[1] === 'packages'
  ) {
    const packageId = decodedSegment(segments[2]);
    if (packageId !== null) {
      return (
        <ConsumerPackagePage
          actionSlots={actionSlots}
          initialProjection={null}
          packageId={packageId}
        />
      );
    }
  }
  if (
    segments.length === 5
    && segments[0] === 'workshop'
    && segments[1] === 'packages'
    && segments[3] === 'releases'
  ) {
    const packageId = decodedSegment(segments[2]);
    const version = decodedSegment(segments[4]);
    if (packageId !== null && version !== null) {
      return (
        <ConsumerExactReleasePage
          actionSlots={actionSlots}
          initialProjection={null}
          packageId={packageId}
          version={version}
        />
      );
    }
  }
  return <ConsumerMissingContent />;
}
