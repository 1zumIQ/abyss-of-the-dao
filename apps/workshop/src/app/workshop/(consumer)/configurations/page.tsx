import type { Metadata } from 'next';

import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

export const dynamic = 'force-static';
export const revalidate = false;

export const metadata: Metadata = {
  title: '本地配置预览 · DaoYuan Workshop',
  description: '选择角色卡，查看已安装内容、依赖关系和调整结果。',
  robots: { index: false, follow: false, noarchive: true },
};

/**
 * This Server Component is deliberately independent from a Registry generation.
 * The consumer layout owns the anonymous browser session and its verified Index.
 */
export default function WorkshopConfigurationsPage() {
  return (
    <div className="l-container l-stack l-stack--lg">
      <LocalPreviewWorkspace />
    </div>
  );
}
