import type { Metadata } from 'next';

import { OpeningDirectoryBridge } from '@/modules/registry/ui/client/OpeningDirectoryBridge';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '开局预设 · Workshop', robots: { index: false, follow: false } };

export default function OpeningPresetsBridgePage() {
  return <OpeningDirectoryBridge />;
}
