import { notFound } from 'next/navigation';

import {
  reviewSubmissionIdSchema,
} from '@daoyuan/review/domain';
import { SubmissionData } from '@daoyuan/review/ui/data/SubmissionData';
import {
  parseReviewSubmissionSectionSearch,
} from '@daoyuan/review/ui/routes';
import { readWorkshopScriptReviewAvailability } from '@/platform/access/script-review';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { ReviewSubmissionWithAnalysis } from './_components/ReviewSubmissionWithAnalysis';

interface ReviewSubmissionPageProps {
  params: Promise<{ submissionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default function ReviewSubmissionPage({
  params,
  searchParams,
}: ReviewSubmissionPageProps) {
  return runPromise(Effect.gen(function* () {
    const parsedSubmissionId = reviewSubmissionIdSchema.safeParse(
      (yield* portStep(() => params)).submissionId,
    );
    if (!parsedSubmissionId.success) notFound();
    const sectionQuery = parseReviewSubmissionSectionSearch((yield* portStep(() => searchParams)));
    if (sectionQuery === undefined) notFound();
    // Unavailable Script Review shows no analysis, so decisions record none shown.
    return (yield* portStep(() => readWorkshopScriptReviewAvailability()))
      ? (
        <ReviewSubmissionWithAnalysis
          initialSectionQuery={sectionQuery}
          submissionId={parsedSubmissionId.data}
        />
      )
      : <SubmissionData initialSectionQuery={sectionQuery} submissionId={parsedSubmissionId.data} />;
  }));
}
