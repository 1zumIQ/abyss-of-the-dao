import { WorkshopAccessGateState } from '@/modules/access/ui';

export const dynamic = 'force-static';
export const revalidate = false;

export default function WorkshopAccessGatePreparingPage() {
  return <WorkshopAccessGateState state="preparing" />;
}
