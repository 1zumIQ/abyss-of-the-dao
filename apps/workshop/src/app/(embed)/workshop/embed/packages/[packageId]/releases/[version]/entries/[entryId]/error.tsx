'use client';

import { useEffect } from 'react';

import { postEmbedError } from '@daoyuan/catalog/embed/ui/modal-bridge';

import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedError({
  error,
  unstable_retry,
}: Readonly<{
  error: Error & { digest?: string };
  unstable_retry: () => void;
}>) {
  useEffect(() => {
    console.error(error);
    postEmbedError('Workshop embed failed', '/workshop/embed/error');
  }, [error]);

  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/error"
      title="Workshop 词条暂时无法打开"
      description="宿主页面仍可继续浏览。"
      action={(
        <button
          className="c-workshop-embed-status__action"
          type="button"
          onClick={unstable_retry}
        >
          重新尝试
        </button>
      )}
    />
  );
}
