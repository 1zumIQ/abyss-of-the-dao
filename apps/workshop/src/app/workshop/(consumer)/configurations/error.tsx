'use client';

import { Button } from '@daoyuan/ui/button';

export default function ConfigurationError() {
  return (
    <section className="c-empty c-empty--full" role="alert">
      <h1 className="c-empty__title">本地预览暂时无法显示</h1>
      <p className="c-empty__description">
        刷新后需要重新选择角色卡，当前调整也会重置。
      </p>
      <div className="c-empty__action">
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          刷新页面
        </Button>
      </div>
    </section>
  );
}
