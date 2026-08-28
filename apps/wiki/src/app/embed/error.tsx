'use client';

import { useEffect } from 'react';
import {
  EmbedModalBridge,
  postEmbedError,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import { EmbedCloseSurface } from '@/modules/catalog/modal/embed/client/EmbedCloseSurface';

export default function EmbedError({
  error,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    postEmbedError('Wiki embed failed', '/embed/error');
  }, [error]);

  return (
    <EmbedModalBridge canonicalPath="/embed/error">
      <EmbedCloseSurface
        title="嵌入内容暂时无法打开"
        description="宿主页面仍可继续浏览。"
      />
    </EmbedModalBridge>
  );
}
