'use client';

import { Button } from '@daoyuan/ui/button';

export default function CreatePackageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">无法打开创建表单</h1>
      <p className="c-empty__description">
        还没有创建任何内容。可以重试，或稍后再回来。
      </p>
      <div className="c-empty__action">
        <Button type="button" onClick={reset}>重试</Button>
      </div>
    </section>
  );
}
