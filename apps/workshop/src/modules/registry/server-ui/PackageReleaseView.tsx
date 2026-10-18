import 'server-only';

import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  entryKindLabels,
  formatBytes,
  formatPublishedDate,
  type PublicPublisherSummaryV1,
} from '@/modules/registry/domain';
import { PageIntro } from '@/modules/shell/static-ui';

import {
  PackageTypeBadge,
  PublisherIdentity,
  RegistryBadge,
  ReleaseHistory,
  type ReleaseHistoryProps,
} from '@/modules/registry/ui';

type PackageReleaseViewArtifact = Readonly<{
  sha256: string;
  byteLength: number;
  mediaType: 'application/vnd.daoyuan.dymod+zip';
}>;

type PackageReleaseViewReleaseCommon = Readonly<{
  packageId: string;
  type: 'dlc' | 'mod';
  version: string;
  displayName: string;
  summary: string;
  publishedAt: string;
  contentCounts: Readonly<{
    worldbook: number;
    character: number;
    regex: number;
    assets: number;
  }>;
  relationCounts: Readonly<{
    dependencies: number;
    conflicts: number;
  }>;
}>;

export type PackageReleaseViewRelease = PackageReleaseViewReleaseCommon & (
  | Readonly<{
      availability: 'available';
      artifact: PackageReleaseViewArtifact & Readonly<{ downloadUrl: string }>;
    }>
  | Readonly<{
      availability: 'yanked';
      artifact: PackageReleaseViewArtifact;
    }>
);

export interface PackageReleaseViewProps {
  release: PackageReleaseViewRelease;
  publisher: PublicPublisherSummaryV1 | null;
  history: ReleaseHistoryProps['history'];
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
  const latestAvailableVersion = history.releases.find(({ availability }) => (
    availability === 'available'
  ))?.version ?? null;

  return (
    <div className="l-container l-stack l-stack--lg">
      <nav className="c-pub-breadcrumbs" aria-label="面包屑">
        <Link href="/workshop">公开目录</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{release.displayName}</span>
      </nav>

      <PageIntro
        title={release.displayName}
        description={release.summary}
        actions={release.availability === 'available' ? (
          <a className="c-button c-button--lg" href={release.artifact.downloadUrl} download>
            下载 .dymod
          </a>
        ) : undefined}
      />

      {release.availability === 'yanked' ? (
        <section className="c-empty c-pub-empty" role="status" aria-label="版本安装状态">
          <h2 className="c-empty__title">这个版本已撤回，禁止新安装</h2>
          <p className="c-empty__description">
            页面仅保留历史说明与校验信息，不再提供发布物下载入口。
          </p>
        </section>
      ) : null}

      <section className="c-panel c-pub-identity" aria-label="版本信息">
        <div className="c-pub-identity__main">
          <div className="c-pub-identity__badges">
            <PackageTypeBadge type={release.type} />
            <RegistryBadge tone="outline">v{release.version}</RegistryBadge>
            {release.availability === 'yanked' ? (
              <RegistryBadge tone="secondary">已撤回</RegistryBadge>
            ) : isLatest ? (
              <RegistryBadge tone="secondary">当前版本</RegistryBadge>
            ) : (
              <RegistryBadge tone="secondary">历史版本</RegistryBadge>
            )}
          </div>
          <code className="c-pub-identity__id c-truncate">{release.packageId}</code>
          <PublisherIdentity publisher={publisher} />
        </div>
        <dl className="c-facts c-pub-identity__facts">
          <div className="c-facts__row">
            <dt>发布时间</dt>
            <dd>
              <time dateTime={release.publishedAt}>
                {formatPublishedDate(release.publishedAt)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>归档大小</dt>
            <dd>{formatBytes(release.artifact.byteLength)}</dd>
          </div>
          <div className="c-facts__row">
            <dt>发布状态</dt>
            <dd>{release.availability === 'available' ? '可安装' : '已撤回'}</dd>
          </div>
        </dl>
      </section>

      <div className="c-pub-release__layout">
        <div className="c-pub-release__content">
          {readme}

          <section className="c-panel" aria-labelledby="release-entries-title">
            <div className="c-panel__head">
              <h2 className="c-panel__title" id="release-entries-title">内容构成</h2>
              <span className="c-panel__meta">{entryCount} 个条目</span>
            </div>
            <div className="c-panel__body l-stack">
              <div className="c-stats">
                {(['worldbook', 'character', 'regex'] as const).map((kind) => (
                  <div className="c-stat" key={kind}>
                    <span className="c-stat__value">{release.contentCounts[kind]}</span>
                    <span className="c-stat__label">{entryKindLabels[kind]}</span>
                  </div>
                ))}
                <div className="c-stat">
                  <span className="c-stat__value">{release.contentCounts.assets}</span>
                  <span className="c-stat__label">图片资源</span>
                </div>
              </div>
              {entries}
              {assets}
            </div>
          </section>

          <section className="c-panel" aria-labelledby="release-relations-title">
            <div className="c-panel__head">
              <h2 className="c-panel__title" id="release-relations-title">依赖与冲突</h2>
              <span className="c-panel__meta">
                {release.relationCounts.dependencies} 项依赖 ·{' '}
                {release.relationCounts.conflicts} 项冲突
              </span>
            </div>
            <div className="c-panel__body l-stack">
              {relations}
            </div>
          </section>

          <section className="c-panel" aria-labelledby="artifact-proof-title">
            <div className="c-panel__head">
              <h2 className="c-panel__title" id="artifact-proof-title">可验证发布物</h2>
            </div>
            <div className="c-panel__body l-stack">
              <p className="c-pub-note">
                {release.availability === 'available'
                  ? '下载后可用公开密钥验证这个文件未被篡改。'
                  : '保留发布物身份用于历史校验；撤回版本不提供新安装入口。'}
              </p>
              <dl className="c-facts">
                <div className="c-facts__row">
                  <dt>SHA-256</dt>
                  <dd><code>{release.artifact.sha256}</code></dd>
                </div>
                <div className="c-facts__row">
                  <dt>Content-Type</dt>
                  <dd><code>{release.artifact.mediaType}</code></dd>
                </div>
              </dl>
            </div>
          </section>
        </div>

        <aside className="c-pub-release__sidebar">
          <ReleaseHistory
            history={history}
            selectedVersion={release.version}
            latestAvailableVersion={latestAvailableVersion}
          />
        </aside>
      </div>
    </div>
  );
}
