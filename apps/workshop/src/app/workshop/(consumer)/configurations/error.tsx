'use client';

import { Button } from '@daoyuan/ui/button';

export default function ConfigurationError({
  reset,
}: Readonly<{
  reset(): void;
}>) {
  return (
    <section className="c-empty c-empty--full" role="alert">
      <h1 className="c-empty__title">本地预览暂时无法显示</h1>
      <p className="c-empty__description">
        可以重新尝试加载，当前选择和调整会保留。
      </p>
      <div className="c-empty__action">
        <Button type="button" variant="outline" onClick={reset}>
          重新尝试
        </Button>
      </div>
    </section>
  );
}
