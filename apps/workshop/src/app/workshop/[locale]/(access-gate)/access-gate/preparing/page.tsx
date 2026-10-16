import { WorkshopAccessGateState } from '@/modules/access/ui';

export default async function WorkshopAccessGatePreparingPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <WorkshopAccessGateState state="preparing" returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'} />;
}
