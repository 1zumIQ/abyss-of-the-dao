'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  formatBytes,
  formatPublishedDate,
  type ConsumerExactReleaseV1,
  type ConsumerPackagePageV1,
} from '@/modules/registry/domain';
import {
  PackageTypeBadge,
  PublisherIdentity,
  RegistryBadge,
  ReleaseHistory,
} from '@/modules/registry/ui';
import { PageIntro } from '@/modules/shell/static-ui';

import { ConsumerReleaseDocument } from './ConsumerReleaseDocument';

type ConsumerHistory = ConsumerPackagePageV1['history'];

function RelationSummary({ release }: Readonly<{
  release: ConsumerExactReleaseV1;
}>) {
  const groups = [
    ['依赖', release.relations.dependencies],
    ['冲突', release.relations.conflicts],
  ] as const;
  return (
    <div className="c-pub-relations">
      {groups.map(([title, relations]) => (
        <section key={title}>
          <h3>{title}</h3>
          {relations.length === 0 ? <p>无</p> : (
            <dl>
              {relations.map((relation) => (
                <div key={relation.targetId}>
                  <dt><code>{relation.targetId}</code></dt>
                  <dd><code>{relation.range}</code></dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
      {release.relations.truncated ? (
        <p className="c-pub-note">这里只展示有界关系摘要，完整关系在本地检查时读取。</p>
      ) : null}
    </div>
  );
}

export function ConsumerReleaseView({
  actions,
  history,
  isLatest,
  release,
}: Readonly<{
  actions: ReactNode;
  history: ConsumerHistory;
  isLatest: boolean;
  release: ConsumerExactReleaseV1;
}>) {
  const latestAvailableVersion = history.releases.find(({ availability }) => (
    availability === 'available'
  ))?.version ?? null;
  const content = [
    ['世界书', release.contentCounts.worldbook],
    ['角色', release.contentCounts.character],
    ['正则', release.contentCounts.regex],
    ['样式', release.contentCounts.styles],
    ['图片资源', release.contentCounts.assets],
  ] as const;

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
        actions={actions}
      />

      {release.availability === 'yanked' ? (
        <section className="c-empty c-pub-empty" role="status" aria-label="版本安装状态">
          <h2 className="c-empty__title">这个版本已撤回，禁止新安装</h2>
          <p className="c-empty__description">
            页面只保留历史事实；已安装的本地版本仍可移出配置。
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
          <PublisherIdentity publisher={release.publisher} />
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
            <dd>{release.availability === 'available' ? '可选择' : '已撤回'}</dd>
          </div>
        </dl>
      </section>

      <div className="c-pub-release__layout">
        <div className="c-pub-release__content">
          <section className="c-panel" aria-labelledby="release-content-title">
            <div className="c-panel__head">
              <h2 className="c-panel__title" id="release-content-title">内容构成</h2>
              <span className="c-panel__meta">来自固定目录索引</span>
            </div>
            <div className="c-panel__body l-stack">
              <div className="c-stats">
                {content.map(([label, count]) => (
                  <div className="c-stat" key={label}>
                    <span className="c-stat__value">{count}</span>
                    <span className="c-stat__label">{label}</span>
                  </div>
                ))}
              </div>
              <p className="c-pub-note">
                README、条目正文与资源清单不进入全量目录索引；本地检查只会按精确闭包读取并验证需要的版本文档。
              </p>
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
            <div className="c-panel__body">
              <RelationSummary release={release} />
            </div>
          </section>

          <section className="c-panel" aria-labelledby="artifact-proof-title">
            <div className="c-panel__head">
              <h2 className="c-panel__title" id="artifact-proof-title">可验证发布物</h2>
            </div>
            <div className="c-panel__body l-stack">
              <p className="c-pub-note">
                V1 的目录选择只调整本地临时方案，不会自动下载或安装发布物。
              </p>
              <dl className="c-facts">
                <div className="c-facts__row">
                  <dt>SHA-256</dt>
                  <dd><code className="c-pub-proof-hash">{release.artifact.sha256}</code></dd>
                </div>
                <div className="c-facts__row">
                  <dt>Content-Type</dt>
                  <dd><code>{release.artifact.mediaType}</code></dd>
                </div>
              </dl>
            </div>
          </section>

          <ConsumerReleaseDocument
            key={`${release.packageId}@${release.version}`}
            packageId={release.packageId}
            version={release.version}
          />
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

export function ConsumerPackageWithoutInstallableReleaseView({
  actions,
  history,
  packageId,
  publisher,
  type,
}: Readonly<{
  actions: ReactNode;
  history: ConsumerHistory;
  packageId: string;
  publisher: ConsumerPackagePageV1['detail']['publisher'];
  type: 'dlc' | 'mod';
}>) {
  return (
    <div className="l-container l-stack l-stack--lg">
      <nav className="c-pub-breadcrumbs" aria-label="面包屑">
        <Link href="/workshop">公开目录</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{packageId}</span>
      </nav>
      <PageIntro
        title={packageId}
        description="这个 package 的正式版本均已撤回，当前没有可选择版本。"
        actions={actions}
      />
      <section className="c-panel c-pub-identity" aria-label="Package 信息">
        <div className="c-pub-identity__main">
          <div className="c-pub-identity__badges">
            <PackageTypeBadge type={type} />
            <RegistryBadge tone="secondary">没有可选择版本</RegistryBadge>
          </div>
          <code className="c-pub-identity__id c-truncate">{packageId}</code>
          <PublisherIdentity publisher={publisher} />
        </div>
      </section>
      <div className="c-pub-release__layout">
        <section className="c-empty" role="status">
          <h2 className="c-empty__title">没有可选择版本</h2>
          <p className="c-empty__description">
            版本历史仅用于只读诊断；所有已撤回版本都禁止新加入或锁定。
          </p>
        </section>
        <aside className="c-pub-release__sidebar">
          <ReleaseHistory
            history={history}
            selectedVersion={null}
            latestAvailableVersion={null}
          />
        </aside>
      </div>
    </div>
  );
}
