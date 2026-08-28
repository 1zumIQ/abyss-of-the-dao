import {
  workshopPackageTagLabel,
  type WorkshopPackageTagId,
} from '@/modules/content/domain/package-tags';

import { RegistryBadge } from './RegistryBadge';

export function PackageTags({
  tags,
}: Readonly<{
  tags: readonly WorkshopPackageTagId[];
}>) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="主题标签" className="c-pub-tags">
      {tags.map((tag) => (
        <li key={tag}>
          <RegistryBadge tone="outline">{workshopPackageTagLabel(tag)}</RegistryBadge>
        </li>
      ))}
    </ul>
  );
}
