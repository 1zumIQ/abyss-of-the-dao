'use client';

import { useEffect } from 'react';
import { EmbedCloseSurface } from '../../components/EmbedCloseSurface';
import { EmbedModalBridge } from '../../components/EmbedModalBridge';

export default function EmbedError({
  error,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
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
