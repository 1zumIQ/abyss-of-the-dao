'use client';

/** Shared skeleton.css owns shimmer styling. This component supplies the base class and aria-hidden; callers own dimensions. */
interface LoadingSkeletonProps {
  className?: string;
  'data-testid'?: string;
}

export function LoadingSkeleton({
  className = '',
  'data-testid': testId,
}: LoadingSkeletonProps) {
  return (
    <span
      className={['c-skeleton', className].filter(Boolean).join(' ')}
      data-testid={testId}
      aria-hidden="true"
    />
  );
}
