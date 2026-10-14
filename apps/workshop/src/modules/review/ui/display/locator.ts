import { messages } from '@/modules/review/ui/display/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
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

function formatTextRange(locator: ValidationLocatorV1, locale: Locale = DEFAULT_LOCALE): string | null {
  if (!('textRange' in locator) || locator.textRange === undefined) return null;
  const { start, end } = locator.textRange;
  return translate(messages, locale, "formattextrange.position", { value1: String(start.line), value2: String(start.column), value3: String(end.line), value4: String(end.column) });
}

export function reviewLocatorLabel(locator: ValidationLocatorV1, locale: Locale = DEFAULT_LOCALE): string {
  const pointer = 'pointer' in locator && locator.pointer
    ? ` · ${locator.pointer}`
    : '';
  const range = formatTextRange(locator, locale);
  const suffix = `${pointer}${range ? ` · ${range}` : ''}`;

  switch (locator.area) {
    case 'package':
      return translate(messages, locale, "reviewlocatorlabel.packageInformation", { value1: String(suffix) });
    case 'version':
      return translate(messages, locale, "reviewlocatorlabel.version", { value1: String(suffix) });
    case 'relations':
      return `${locator.target.relation === 'dependency' ? translate(messages, locale, "relationspanel.dependency") : translate(messages, locale, "relationspanel.conflict")} · ${locator.target.targetId}${suffix}`;
    case 'entries':
      return translate(messages, locale, "reviewlocatorlabel.entry", { value1: String(locator.target.entryId), value2: String(suffix) });
    case 'assets':
      return translate(messages, locale, "reviewlocatorlabel.asset", { value1: String(locator.target.assetId), value2: String(suffix) });
    case 'styles':
      return translate(messages, locale, "reviewlocatorlabel.styleFile", { value1: String(locator.target.path), value2: String(suffix) });
    case 'readme':
      return `README${suffix}`;
  }
}
