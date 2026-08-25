'use client';

import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedNotFound() {
  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/not-found"
      title="未找到 Workshop 词条"
      description="这个发布版本或词条不存在，也可能不支持嵌入预览。"
    />
  );
}
