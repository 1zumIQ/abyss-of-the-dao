import type { Metadata } from 'next';

import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

export const metadata: Metadata = {
  title: '本地配置预览 · DaoYuan Workshop',
  description: '在当前浏览器标签页内读取角色卡 JSON，预览已安装内容、依赖和准备中的调整。',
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
            选择角色卡 JSON，在当前标签页检查已安装内容、依赖和准备中的调整。
          </p>
        </div>
      </header>

      <p className="c-preview-privacy-note">
        文件只在当前浏览器内存中读取，不会上传或保存。刷新、关闭标签页或离开 Workshop
        消费者页面后，需要重新选择文件。
      </p>

      <LocalPreviewWorkspace />
    </div>
  );
}
