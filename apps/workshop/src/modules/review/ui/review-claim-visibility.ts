type DecidedReview = Readonly<{
  outcome: 'approved' | 'rejected';
}>;

export function isReviewClaimControlVisible(
  decision: DecidedReview | null,
): boolean {
  return decision === null;
}
