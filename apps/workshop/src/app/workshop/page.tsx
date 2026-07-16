import { notFound } from 'next/navigation';

export default function WorkshopPage() {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();

  return (
    <main className="c-workshop-placeholder">
      <p>DaoYuan Workshop zone is ready.</p>
    </main>
  );
}
