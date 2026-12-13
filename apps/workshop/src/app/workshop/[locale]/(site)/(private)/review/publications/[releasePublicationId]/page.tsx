import { notFound } from 'next/navigation';

import {
  releasePublicationIdSchema,
} from '@daoyuan/publication/domain/release-publication';
import {
  PublicationData,
} from '@daoyuan/review/ui/data/PublicationData';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

interface ReviewPublicationPageProps {
  params: Promise<{ releasePublicationId: string }>;
}

export default function ReviewPublicationPage({
  params,
}: ReviewPublicationPageProps) {
  return runPromise(Effect.gen(function* () {
    const publicationId = releasePublicationIdSchema.safeParse(
      (yield* portStep(() => params)).releasePublicationId,
    );
    if (!publicationId.success) notFound();
    return <PublicationData releasePublicationId={publicationId.data} />;
  }));
}
