'use client';

import { Button } from '@daoyuan/ui/button';

export default function ConfigurationError() {
  return (
    <section className="c-empty c-empty--full" role="alert">
      <h1 className="c-empty__title">暂时无法读取配置</h1>
      <p className="c-empty__description">
        服务端没有返回可验证的配置数据。你已保存的配置不会因此改变。
      </p>
      <div className="c-empty__action">
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          重新读取
        </Button>
      </div>
    </section>
  );
}
