'use client';

/**
 * 骨架微光的基类来自 `@daoyuan/ui/skeleton.css`(与 workshop 同一份实现),
 * 这里只负责施加基类与 `aria-hidden`;尺寸由调用方的修饰类给出。
 */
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
