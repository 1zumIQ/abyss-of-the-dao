'use client';

import { Button } from '@daoyuan/ui/button';

export default function DraftEditorError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="c-empty c-empty--full" role="alert">
      <h1 className="c-empty__title">草稿暂时无法打开</h1>
      <p className="c-empty__description">
        本地尚未确认的输入会保留在当前页面；重试前请先复制重要文本。
      </p>
      <div className="c-empty__action">
        <Button type="button" onClick={reset}>重新读取</Button>
      </div>
    </section>
  );
}
