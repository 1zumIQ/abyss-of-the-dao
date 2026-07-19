import type { ValidationLocatorV1 } from '@/modules/content/domain';

export function reviewLocatorTargetId(locator: ValidationLocatorV1): string {
  switch (locator.area) {
    case 'package':
      return 'review-package';
    case 'version':
      return 'review-version';
    case 'relations':
      return `review-relation-${locator.target.relation}-${locator.target.targetId}`;
    case 'entries':
      return `review-entry-${locator.target.entryId}`;
    case 'assets':
      return `review-asset-${locator.target.assetId}`;
    case 'styles':
    case 'readme':
      return `review-file-${locator.target.path}`;
  }
}

function formatTextRange(locator: ValidationLocatorV1): string | null {
  if (!('textRange' in locator) || locator.textRange === undefined) return null;
  const { start, end } = locator.textRange;
  return `第 ${start.line}:${start.column}–${end.line}:${end.column} 位`;
}

export function reviewLocatorLabel(locator: ValidationLocatorV1): string {
  const pointer = 'pointer' in locator && locator.pointer
    ? ` · ${locator.pointer}`
    : '';
  const range = formatTextRange(locator);
  const suffix = `${pointer}${range ? ` · ${range}` : ''}`;

  switch (locator.area) {
    case 'package':
      return `包信息${suffix}`;
    case 'version':
      return `版本${suffix}`;
    case 'relations':
      return `${locator.target.relation === 'dependency' ? '依赖' : '冲突'} · ${locator.target.targetId}${suffix}`;
    case 'entries':
      return `条目 · ${locator.target.entryId}${suffix}`;
    case 'assets':
      return `资源 · ${locator.target.assetId}${suffix}`;
    case 'styles':
      return `样式文件 · ${locator.target.path}${suffix}`;
    case 'readme':
      return `README${suffix}`;
  }
}
