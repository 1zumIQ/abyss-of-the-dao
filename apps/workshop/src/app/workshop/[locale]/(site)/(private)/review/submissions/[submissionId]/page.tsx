import { notFound } from 'next/navigation';

import {
  reviewSubmissionIdSchema,
} from '@/modules/review/domain';
import {
  ReviewSubmissionData,
} from '@/modules/review/ui/data/ReviewSubmissionData';
import {
  parseReviewSubmissionSectionSearch,
} from '@/modules/review/ui/routes';

interface ReviewSubmissionPageProps {
  params: Promise<{ submissionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ReviewSubmissionPage({
  params,
  searchParams,
}: ReviewSubmissionPageProps) {
  const parsedSubmissionId = reviewSubmissionIdSchema.safeParse(
    (await params).submissionId,
  );
  if (!parsedSubmissionId.success) notFound();
  const sectionQuery = parseReviewSubmissionSectionSearch(await searchParams);
  if (sectionQuery === undefined) notFound();
  return (
    <ReviewSubmissionData
      initialSectionQuery={sectionQuery}
      submissionId={parsedSubmissionId.data}
    />
  );
}
