'use client';

import { Button } from '@daoyuan/ui/button';

export default function ConfigurationError() {
  return (
    <section className="c-configuration-auth-state" role="alert">
      <p>Configuration unavailable</p>
      <h1>暂时无法读取配置</h1>
      <span>服务端没有返回可验证的配置读模型。你的旧有效配置不会因此改变。</span>
      <Button type="button" variant="outline" onClick={() => window.location.reload()}>
        重新读取
      </Button>
    </section>
  );
}
