import type { Metadata } from 'next';

import { WorkshopConsumerPreview } from '@/modules/registry/ui/client/WorkshopConsumerPreview';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '开局预设 · Workshop', robots: { index: false, follow: false } };

export default function OpeningPresetsBridgePage() {
  return <WorkshopConsumerPreview />;
}
