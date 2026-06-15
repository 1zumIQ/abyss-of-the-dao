'use client';

import { Button } from '@/components/ui/button';

export default function ShareError({
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <main className="l-app-shell">
      <div className="c-state-view c-state-view--error">
        <p>分享链接暂时无法打开</p>
        <Button type="button" onClick={() => unstable_retry()}>
          重试
        </Button>
      </div>
    </main>
  );
}
