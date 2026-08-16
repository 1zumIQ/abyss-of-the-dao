'use client';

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
      className={['c-loading-skeleton', className].filter(Boolean).join(' ')}
      data-testid={testId}
      aria-hidden="true"
    />
  );
}
