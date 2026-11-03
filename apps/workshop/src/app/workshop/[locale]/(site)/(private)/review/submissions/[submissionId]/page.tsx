import { notFound } from 'next/navigation';

import {
  reviewSubmissionIdSchema,
} from '@daoyuan/review/domain';
import { SubmissionData } from '@daoyuan/review/ui/data/SubmissionData';
import {
  parseReviewSubmissionSectionSearch,
} from '@daoyuan/review/ui/routes';
import { readWorkshopScriptReviewAvailability } from '@/platform/access/script-review';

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
  // Unavailable Script Review shows no analysis, so decisions record none shown.
  return await readWorkshopScriptReviewAvailability()
    ? (
      <ReviewSubmissionWithAnalysis
        initialSectionQuery={sectionQuery}
        submissionId={parsedSubmissionId.data}
      />
    )
    : <SubmissionData initialSectionQuery={sectionQuery} submissionId={parsedSubmissionId.data} />;
}
