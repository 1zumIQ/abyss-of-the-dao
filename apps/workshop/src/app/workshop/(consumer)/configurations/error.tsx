'use client';

import { Button } from '@daoyuan/ui/button';

export default function ConfigurationError() {
  return (
    <section className="c-empty c-empty--full" role="alert">
      <h1 className="c-empty__title">本地预览暂时无法显示</h1>
      <p className="c-empty__description">
        刷新会清空当前标签页内的角色卡和调整。确认不再需要这些临时内容后再继续。
      </p>
      <div className="c-empty__action">
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          刷新页面
        </Button>
      </div>
    </section>
  );
}
