'use client';

interface LoadingSkeletonProps {
  className?: string;
}

export function LoadingSkeleton({ className = '' }: LoadingSkeletonProps) {
  return (
    <span
      className={['c-loading-skeleton', className].filter(Boolean).join(' ')}
      aria-hidden="true"
    />
  );
}
