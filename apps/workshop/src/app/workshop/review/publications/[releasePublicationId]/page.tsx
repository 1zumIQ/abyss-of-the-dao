import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import { releasePublicationIdSchema } from '@/modules/review/domain';
import {
  PublicationStatus,
  ReviewPage,
} from '@/modules/review/ui';
import {
  PublicationRetry,
  ReviewAccessNotice,
} from '@/modules/review/ui/client';

import {
  captureReviewPageAccess,
  readReviewPublicationPage,
  ReviewPageAccessError,
} from '../../_lib/page-data';
import { reviewPublicationRoute } from '../../_lib/routes';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;

interface ReviewPublicationPageProps {
  params: Promise<{ releasePublicationId: string }>;
}

export default async function ReviewPublicationPage({
  params,
}: ReviewPublicationPageProps) {
  noStore();
  const publicationId = releasePublicationIdSchema.safeParse(
    (await params).releasePublicationId,
  );
  if (!publicationId.success) notFound();

  const publication = await captureReviewPageAccess(
    () => readReviewPublicationPage(publicationId.data),
  );
  if (publication instanceof ReviewPageAccessError) {
    if (publication.access === 'not_found') notFound();
    return (
      <ReviewAccessNotice
        kind={publication.access}
        returnTo={reviewPublicationRoute(publicationId.data)}
      />
    );
  }

  return (
    <ReviewPage
      lead="批准后会生成独立的发布任务;这里展示它的持久化状态与每一次尝试。"
      title={`发布记录 ${publication.packageId}@${publication.version}`}
    >
      <PublicationStatus publication={publication}>
        <PublicationRetry
          canRetry={publication.canRetry}
          releasePublicationId={publication.releasePublicationId}
        />
      </PublicationStatus>
    </ReviewPage>
  );
}
