'use client';

import type { Route } from 'next';
import type { ReactNode } from 'react';
import { useId } from 'react';

import {
  formatBytes,
  formatPublishedDate,
} from '@/modules/registry/domain/presentation';
import type {
  ConsumerExactReleaseV1,
  ConsumerPackagePageV1,
} from '@/modules/registry/domain/public-index-query';
import { PackageTypeBadge } from '@/modules/registry/ui/PackageTypeBadge';
import { PackageDownloadCount } from '@/modules/registry/ui/PackageDownloadCount';
import { PublisherIdentity } from '@/modules/registry/ui/PublisherIdentity';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ReleaseHistory } from '@/modules/registry/ui/ReleaseHistory';

import { ConsumerBackLink } from './ConsumerBackLink';
import { ConsumerReleaseShowcase } from './ConsumerReleaseShowcase';

type ConsumerHistory = ConsumerPackagePageV1['history'];

export interface ConsumerReleaseBackDestination {
  fallbackHref: Route;
  label: string;
}

function RelationsPanel({ release }: Readonly<{
  release: ConsumerExactReleaseV1;
}>) {
  const groups = [
    ['依赖', release.relations.dependencies],
    ['冲突', release.relations.conflicts],
  ] as const;
  return (
    <section className="c-panel" aria-labelledby="release-relations-title">
      <div className="c-panel__head">
        <h2 className="c-panel__title" id="release-relations-title">依赖与冲突</h2>
        <span className="c-panel__meta">
          {release.relationCounts.dependencies} 项依赖 ·{' '}
          {release.relationCounts.conflicts} 项冲突
        </span>
      </div>
      <div className="c-panel__body l-stack">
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
        </div>
        {release.relations.truncated ? (
          <p className="c-pub-note">还有更多关系，将在本地预览中显示。</p>
        ) : null}
      </div>
    </section>
  );
}

export function ConsumerReleaseView({
  actions,
  back,
  downloadCount,
  history,
  isLatest,
  release,
}: Readonly<{
  actions: ReactNode;
  back: ConsumerReleaseBackDestination;
  downloadCount: number | null;
  history: ConsumerHistory;
  isLatest: boolean;
  release: ConsumerExactReleaseV1;
}>) {
  const latestAvailableVersion = history.releases.find(({ availability }) => (
    availability === 'available'
  ))?.version ?? null;
  // 内容芯片与 showcase 分区共享同一锚点前缀,点击芯片即跳转对应分区。
  const regionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const contentChips = ([
    ['图片资源', release.contentCounts.assets, 'assets'],
    ['世界书', release.contentCounts.worldbook, 'entries'],
    ['角色', release.contentCounts.character, 'entries'],
    ['正则', release.contentCounts.regex, 'entries'],
    ['样式', release.contentCounts.styles, 'styles'],
  ] as const).filter(([, count]) => count > 0);

  return (
    <div className="c-pub-release l-container l-stack l-stack--lg">
      <nav aria-label="返回">
        <ConsumerBackLink fallbackHref={back.fallbackHref}>
          {back.label}
        </ConsumerBackLink>
      </nav>

      <header className="c-pub-hero">
        <div className="c-pub-hero__main">
          <div className="c-pub-hero__badges">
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
          <h1 className="c-pub-hero__title">{release.displayName}</h1>
          {release.summary.length > 0 ? (
            <p className="c-pub-hero__summary">{release.summary}</p>
          ) : null}
          <p className="c-pub-hero__package-id">
            作品编号：<code>{release.packageId}</code>
          </p>
        </div>
        <div className="c-pub-hero__aside">
          <div className="c-pub-hero__meta">
            <PublisherIdentity publisher={release.publisher} variant="compact" />
            <time dateTime={release.publishedAt}>
              {formatPublishedDate(release.publishedAt)}
            </time>
            <span>Size: {formatBytes(release.artifact.byteLength)}</span>
          </div>
          <div className="c-pub-hero__controls">
            <div className="c-pub-hero__actions">{actions}</div>
            <div className="c-pub-hero__details">
              {contentChips.length > 0 ? (
                <nav className="c-pub-chips" aria-label="内容构成">
                  {contentChips.map(([label, count, anchor]) => (
                    <a
                      className="c-pub-chip"
                      href={`#${regionId}-${anchor}`}
                      key={`${label}-${anchor}`}
                    >
                      <strong>{count}</strong>
                      {label}
                    </a>
                  ))}
                </nav>
              ) : null}
              <PackageDownloadCount count={downloadCount} />
            </div>
          </div>
        </div>
      </header>

      {release.availability === 'yanked' ? (
        <section className="c-empty c-pub-empty" role="status" aria-label="版本安装状态">
          <h2 className="c-empty__title">这个版本已撤回</h2>
          <p className="c-empty__description">
            不能再选择这个版本。如果已经安装，仍可卸载。
          </p>
        </section>
      ) : null}

      <div className="c-pub-release__layout">
        <div className="c-pub-release__content">
          <ConsumerReleaseShowcase
            key={`${release.packageId}@${release.version}`}
            packageId={release.packageId}
            version={release.version}
            availability={release.availability}
            regionId={regionId}
          />
        </div>

        <aside className="c-pub-release__sidebar l-stack">
          <ReleaseHistory
            history={history}
            selectedVersion={release.version}
            latestAvailableVersion={latestAvailableVersion}
          />
          <RelationsPanel release={release} />
        </aside>
      </div>
    </div>
  );
}

export function ConsumerPackageWithoutInstallableReleaseView({
  actions,
  back,
  downloadCount,
  history,
  packageId,
  publisher,
  type,
}: Readonly<{
  actions: ReactNode;
  back: ConsumerReleaseBackDestination;
  downloadCount: number | null;
  history: ConsumerHistory;
  packageId: string;
  publisher: ConsumerPackagePageV1['detail']['publisher'];
  type: 'dlc' | 'mod';
}>) {
  return (
    <div className="c-pub-release l-container l-stack l-stack--lg">
      <nav aria-label="返回">
        <ConsumerBackLink fallbackHref={back.fallbackHref}>
          {back.label}
        </ConsumerBackLink>
      </nav>
      <header className="c-pub-hero">
        <div className="c-pub-hero__main">
          <div className="c-pub-hero__badges">
            <PackageTypeBadge type={type} />
            <RegistryBadge tone="secondary">没有可选择版本</RegistryBadge>
          </div>
          <h1 className="c-pub-hero__title">{packageId}</h1>
        </div>
        <div className="c-pub-hero__aside">
          <div className="c-pub-hero__meta">
            <PublisherIdentity publisher={publisher} variant="compact" />
          </div>
          <div className="c-pub-hero__controls">
            <div className="c-pub-hero__actions">{actions}</div>
            <div className="c-pub-hero__details">
              <PackageDownloadCount count={downloadCount} />
            </div>
          </div>
        </div>
      </header>
      <section className="c-empty" role="status">
        <h2 className="c-empty__title">没有可选择版本</h2>
        <p className="c-empty__description">
          你仍可查看版本历史，但不能再安装或固定这些版本。
        </p>
      </section>
      <ReleaseHistory
        history={history}
        selectedVersion={null}
        latestAvailableVersion={null}
      />
    </div>
  );
}
