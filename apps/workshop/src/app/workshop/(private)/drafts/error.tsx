'use client';

import { WorkshopRouteError } from '@/modules/shell/ui';

export default function DraftEditorError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <WorkshopRouteError
      title="草稿暂时无法打开"
      description="本地尚未确认的输入会保留在当前页面；重试前请先复制重要文本。"
      actionLabel="重新读取"
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_draft_editor"
    />
  );
}
