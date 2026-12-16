'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { messages } from './messages';
import type { WorkshopLoreDirectoryNotice } from './useWorkshopLoreDirectory';

/** A directory the browser is still loading, or failed to load, in place of its entries. */
export function LoreDirectoryNotice({ notice }: { notice: WorkshopLoreDirectoryNotice }) {
  const t = useTranslations(messages);
  if (notice.state === 'loading') {
    return <p className="c-lore-directory__empty" role="status">{t('loadingLoreDirectory')}</p>;
  }
  return (
    <div className="c-lore-directory__empty" role="alert">
      <p>{t('loreDirectoryUnavailable')}</p>
      <Button type="button" variant="outline" size="sm" onClick={notice.retry}>{t('reload')}</Button>
    </div>
  );
}
