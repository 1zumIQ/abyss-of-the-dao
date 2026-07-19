'use client';

import { Button } from '@daoyuan/ui/button';

export default function AuthoringDashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="c-authoring-error"><h1>暂时无法打开作者工作台</h1><p>你的创作没有被修改。可以重新读取服务端状态。</p><Button type="button" onClick={reset}>重试</Button></section>;
}
