'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useFortunePage } from "./FortunePageProvider";
import { Badge } from '@daoyuan/ui/badge';

export function FortuneCountBadge() {
  const t = useTranslations(messages);
  const { data } = useFortunePage();
  return <Badge variant="outline">{data.stats.fortuneCount} {t(data.stats.fortuneCount === 1 ? 'fortuneOne' : 'fortunes')}</Badge>;
}
