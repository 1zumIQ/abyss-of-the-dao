import { notFound } from 'next/navigation';

export default function ScriptsPage() {
  if (process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') notFound();

  return <main>DaoYuan Scripts service is enabled.</main>;
}
