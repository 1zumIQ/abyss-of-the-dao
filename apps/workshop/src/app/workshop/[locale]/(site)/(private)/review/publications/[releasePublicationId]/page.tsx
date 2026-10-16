import { notFound } from 'next/navigation';

import {
  releasePublicationIdSchema,
} from '@/modules/publication/domain/release-publication';
import {
  ReviewPublicationData,
} from '@/modules/review/ui/data/ReviewPublicationData';

interface ReviewPublicationPageProps {
  params: Promise<{ releasePublicationId: string }>;
}

export default async function ReviewPublicationPage({
  params,
}: ReviewPublicationPageProps) {
  const publicationId = releasePublicationIdSchema.safeParse(
    (await params).releasePublicationId,
  );
  if (!publicationId.success) notFound();
  return <ReviewPublicationData releasePublicationId={publicationId.data} />;
}
