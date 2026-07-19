import { unstable_noStore as noStore } from 'next/cache';
import { notFound } from 'next/navigation';

import { releasePublicationIdSchema } from '@/modules/review/domain';
import {
  PublicationStatus,
  ReviewAccessNotice,
  ReviewPage,
} from '@/modules/review/ui';
import { PublicationRetry } from '@/modules/review/ui/client';

import {
  captureReviewPageAccess,
  readReviewPublicationPage,
  ReviewPageAccessError,
} from '../../_lib/page-data';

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
    return <ReviewAccessNotice kind={publication.access} />;
  }

  return (
    <ReviewPage
      lead="发布决定与技术执行相互独立；这里直接读取数据库中的持久化状态与完整尝试历史。"
      title={`${publication.packageId}@${publication.version}`}
    >
      <PublicationStatus publication={publication} />
      <PublicationRetry
        canRetry={publication.canRetry}
        releasePublicationId={publication.releasePublicationId}
      />
    </ReviewPage>
  );
}
