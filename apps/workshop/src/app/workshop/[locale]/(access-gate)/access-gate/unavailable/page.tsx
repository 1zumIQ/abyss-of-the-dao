import { WorkshopAccessGateState } from '@/modules/access/ui';

export default async function WorkshopAccessGateUnavailablePage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo } = await searchParams;
  return <WorkshopAccessGateState state="unavailable" returnTo={typeof returnTo === 'string' ? returnTo : '/workshop'} />;
}
