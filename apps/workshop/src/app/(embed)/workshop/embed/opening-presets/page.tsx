import type { Metadata } from 'next';

import { WorkshopConsumerPreview } from '@/modules/registry/ui/client/WorkshopConsumerPreview';
import { readWorkshopRuntimeEnvironment } from '#workshop/provider/runtime-environment';

export const revalidate = 31_536_000;
export const metadata: Metadata = { title: '开局预设 · Workshop', robots: { index: false, follow: false } };

export default function OpeningPresetsBridgePage() {
  return <WorkshopConsumerPreview publicPreview={readWorkshopRuntimeEnvironment() === 'production'} />;
}
