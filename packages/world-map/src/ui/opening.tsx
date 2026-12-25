'use client';

import { useState } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

/**
 * Stands in for the map while its code and its first pictures load: a compass whose rings turn against each other. Once the map is `ready` it opens up and is
 * gone, and the clouds that the map itself paints part behind it. Nothing in it is laid out or painted again as it moves.
 */
export function MapOpening({ ready }: Readonly<{ ready: boolean }>) {
  const t = useTranslations(messages);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <div className="c-world-map__opening" data-ready={ready || undefined} onTransitionEnd={({ target, currentTarget }) => { if (target === currentTarget) setGone(true); }}>
      <div className="c-world-map__compass" aria-hidden="true"><i /><i /><i /></div>
      <p role="status">{ready ? null : t('opening')}</p>
    </div>
  );
}
