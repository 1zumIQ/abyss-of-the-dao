import { notFound } from 'next/navigation';

import {
  reviewSubmissionIdSchema,
} from '@daoyuan/review/domain';
import {
  parseReviewSubmissionSectionSearch,
} from '@daoyuan/review/ui/routes';

import { ReviewSubmissionWithAnalysis } from './_components/ReviewSubmissionWithAnalysis';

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
    <ReviewSubmissionWithAnalysis
      initialSectionQuery={sectionQuery}
      submissionId={parsedSubmissionId.data}
    />
  );
}
