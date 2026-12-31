'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { MessageCircle } from 'lucide-react';

import { messages } from './messages';

/**
 * What a sharer wrote about a whole subject, above it. A message about a
 * passage shows at the passage instead, from its highlight.
 */
export function SharedMessage({ share }: { share: Readonly<{ message?: string; fragment?: string }> | undefined }) {
  const t = useTranslations(messages);
  if (!share?.message || share.fragment) return null;
  return (
    <aside className="c-shared-message" aria-label={t('sharedMessage')}>
      <MessageCircle aria-hidden="true" className="size-4" />
      <p>{share.message}</p>
    </aside>
  );
}
