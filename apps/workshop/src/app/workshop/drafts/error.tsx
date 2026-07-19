'use client';

import { Button } from '@daoyuan/ui/button';

export default function DraftEditorError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="c-authoring-error"><h1>草稿区块暂时不可用</h1><p>本地尚未确认的输入会保留在当前页面；重试前请先复制重要文本。</p><Button type="button" onClick={reset}>重新读取</Button></section>;
}
