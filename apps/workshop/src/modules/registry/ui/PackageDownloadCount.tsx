import { Download } from 'lucide-react';

import {
  formatCompactCount,
  formatFullCount,
} from '@/modules/registry/domain/presentation';

export function PackageDownloadCount({
  count,
}: Readonly<{ count: number | null }>) {
  const label = count === null
    ? '下载量暂不可用'
    : `下载量 ${formatFullCount(count)}`;

  return (
    <span className="c-package-download-count" aria-label={label} title={label}>
      <Download aria-hidden="true" />
      <span aria-hidden="true">
        {count === null ? '—' : formatCompactCount(count)}
      </span>
    </span>
  );
}
