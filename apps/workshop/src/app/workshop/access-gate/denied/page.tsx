import { WorkshopAccessGateState } from '@/modules/access/ui';

export const dynamic = 'force-static';
export const revalidate = false;

export default function WorkshopAccessGateDeniedPage() {
  return <WorkshopAccessGateState state="denied" />;
}
