import { notFound } from 'next/navigation';

export default function ScriptsPage() {
  if (process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED !== 'true') notFound();

  return <main>道渊脚本服务已启用。</main>;
}
