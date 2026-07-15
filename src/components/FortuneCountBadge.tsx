'use client';

import { Badge } from '@/shared/ui';
import { useFortunePage } from './FortunePageProvider';

export function FortuneCountBadge() {
  const { data } = useFortunePage();
  if (!data) return null;
  return <Badge variant="outline">{data.stats.fortuneCount} 条气运</Badge>;
}
