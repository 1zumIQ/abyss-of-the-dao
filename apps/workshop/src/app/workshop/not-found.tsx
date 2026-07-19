import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import { StatePanel } from '@/modules/shell/ui';

export default function WorkshopNotFound() {
  return (
    <StatePanel
      eyebrow="Not found"
      title="这里没有可公开的内容"
      description="这个包、版本或发布者可能不存在，也可能已经从公开目录移除。"
      action={(
        <Button asChild>
          <Link href="/workshop">返回公开目录</Link>
        </Button>
      )}
    />
  );
}
