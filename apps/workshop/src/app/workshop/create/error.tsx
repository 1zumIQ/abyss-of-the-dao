'use client';

import { Button } from '@daoyuan/ui/button';

export default function CreatePackageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="c-authoring-error"><h1>无法打开创建表单</h1><p>服务端尚未创建任何 package。</p><Button type="button" onClick={reset}>重试</Button></section>;
}
