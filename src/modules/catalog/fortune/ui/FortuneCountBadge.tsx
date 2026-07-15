'use client';

import { useFortunePage } from './FortunePageProvider';
import { Badge } from '@/shared/ui';

export function FortuneCountBadge() {
  const { data } = useFortunePage();
  if (!data) return null;
  return <Badge variant="outline">{data.stats.fortuneCount} 条气运</Badge>;
}
