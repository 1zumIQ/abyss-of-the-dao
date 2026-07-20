'use client';

import { Button } from '@daoyuan/ui/button';

export default function AuthoringDashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">暂时无法打开创作中心</h1>
      <p className="c-empty__description">
        你的作品没有被修改，只是这次读取失败了。可以重试，或稍后再回来。
      </p>
      <div className="c-empty__action">
        <Button type="button" onClick={reset}>重试</Button>
      </div>
    </section>
  );
}
