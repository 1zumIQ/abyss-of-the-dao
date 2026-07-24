'use client';

import { ReviewErrorView } from '@/modules/review/ui/client';

export default function WorkshopReviewError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <ReviewErrorView
      digest={error.digest}
      errorName={error.name}
      reset={reset}
    />
  );
}
