'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

export function WorkshopPreviewFullPreviewLink() {
  return (
    <Button asChild variant="outline">
      <Link href="/workshop/configurations">查看完整预览</Link>
    </Button>
  );
}
