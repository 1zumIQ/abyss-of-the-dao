import type { Metadata } from 'next';

import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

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
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">本地配置预览</h1>
          <p className="c-page-head__description">
            选择角色卡，查看已安装内容和可以进行的调整。
          </p>
        </div>
      </header>

      <p className="c-preview-privacy-note">
        文件仅用于本次预览，不会上传。刷新页面后需重新选择。
      </p>

      <LocalPreviewWorkspace />
    </div>
  );
}
