import 'server-only';

import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  entryKindLabels,
  formatBytes,
  formatPublishedDate,
  type PublicPublisherSummaryV1,
  type PublicReleaseHistoryV1,
  type PublicReleaseOverviewV1,
} from '@/modules/registry/domain';
import { PageIntro } from '@/modules/shell/static-ui';

import {
  PackageTypeBadge,
  PublisherIdentity,
  RegistryBadge,
  ReleaseHistory,
} from '@/modules/registry/ui';

export interface PackageReleaseViewProps {
  release: PublicReleaseOverviewV1;
  publisher: PublicPublisherSummaryV1 | null;
  history: PublicReleaseHistoryV1;
  isLatest: boolean;
  readme: ReactNode;
  entries: ReactNode;
  assets: ReactNode;
  relations: ReactNode;
}

export function PackageReleaseView({
  release,
  publisher,
  history,
  isLatest,
  readme,
  entries,
  assets,
  relations,
}: PackageReleaseViewProps) {
  const entryCount = release.contentCounts.worldbook
    + release.contentCounts.character
    + release.contentCounts.regex;

  return (
    <div className="c-release-page">
      <nav className="c-breadcrumbs" aria-label="面包屑">
        <Link href="/workshop">公开目录</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{release.displayName}</span>
      </nav>

      <PageIntro
        eyebrow={isLatest ? 'Latest release' : 'Historical release'}
        title={release.displayName}
        description={release.summary}
        actions={(
          <a
            className="c-registry-action c-registry-action--large"
            href={release.artifact.downloadUrl}
            download
          >
            下载 .dymod
          </a>
        )}
      />

      <section className="c-release-identity" aria-label="版本身份">
        <div className="c-release-identity__badges">
          <PackageTypeBadge type={release.type} />
          <RegistryBadge tone="outline">v{release.version}</RegistryBadge>
          {isLatest ? (
            <RegistryBadge tone="secondary">当前版本</RegistryBadge>
          ) : null}
        </div>
        <code>{release.packageId}</code>
        <PublisherIdentity publisher={publisher} />
        <dl>
          <div>
            <dt>发布时间</dt>
            <dd>
              <time dateTime={release.publishedAt}>
                {formatPublishedDate(release.publishedAt)}
              </time>
            </dd>
          </div>
          <div>
            <dt>归档大小</dt>
            <dd>{formatBytes(release.artifact.byteLength)}</dd>
          </div>
          <div>
            <dt>签名密钥</dt>
            <dd><code>{release.signingKeyId}</code></dd>
          </div>
        </dl>
      </section>

      <div className="c-release-layout">
        <div className="c-release-content">
          {readme}

          <section className="c-release-section" aria-labelledby="release-entries-title">
            <div className="c-section-heading">
              <div>
                <p>Structured content</p>
                <h2 id="release-entries-title">内容构成</h2>
              </div>
              <span>{entryCount} 个条目</span>
            </div>
            <dl className="c-entry-summary">
              {(['worldbook', 'character', 'regex'] as const).map((kind) => (
                <div key={kind}>
                  <dt>{entryKindLabels[kind]}</dt>
                  <dd>{release.contentCounts[kind]}</dd>
                </div>
              ))}
              <div>
                <dt>图片资源</dt>
                <dd>{release.contentCounts.assets}</dd>
              </div>
            </dl>
            {entries}
            {assets}
          </section>

          <section className="c-release-section" aria-labelledby="release-relations-title">
            <div className="c-section-heading">
              <div>
                <p>Resolution graph</p>
                <h2 id="release-relations-title">依赖与冲突</h2>
              </div>
              <span>
                {release.relationCounts.dependencies} 项依赖 ·{' '}
                {release.relationCounts.conflicts} 项冲突
              </span>
            </div>
            {relations}
          </section>

          <section className="c-artifact-proof" aria-labelledby="artifact-proof-title">
            <div>
              <p>Verified artifact</p>
              <h2 id="artifact-proof-title">可验证发布物</h2>
              <span>下载后可用公开密钥验证归档签名与内容完整性。</span>
            </div>
            <dl>
              <div>
                <dt>SHA-256</dt>
                <dd><code>{release.artifact.sha256}</code></dd>
              </div>
              <div>
                <dt>Content-Type</dt>
                <dd><code>{release.artifact.contentType}</code></dd>
              </div>
            </dl>
          </section>
        </div>

        <aside className="c-release-sidebar">
          <ReleaseHistory history={history} selectedVersion={release.version} />
        </aside>
      </div>
    </div>
  );
}
