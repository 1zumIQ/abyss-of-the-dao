'use client';

import { Button } from '@daoyuan/ui/button';

import { StatePanel } from '@/modules/shell/ui';

export default function WorkshopError({
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <StatePanel
      eyebrow="Registry unavailable"
      title="创意工坊暂时无法打开"
      description="公开内容没有丢失。请稍后重试，或先返回《道渊》Wiki。"
      action={(
        <Button type="button" onClick={() => unstable_retry()}>
          重新载入
        </Button>
      )}
    />
  );
}
