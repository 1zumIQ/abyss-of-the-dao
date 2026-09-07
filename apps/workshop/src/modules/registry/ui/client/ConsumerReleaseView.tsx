'use client';

import {
  BookOpen,
  Braces,
  Images,
  Paintbrush,
  UserRound,
} from 'lucide-react';
import type { Route } from 'next';
import { useId, type ReactNode } from 'react';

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
import { PackageTags } from '@/modules/registry/ui/PackageTags';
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
    <section
      className="c-pub-side-section c-pub-relations-panel"
      aria-labelledby="release-relations-title"
    >
      <div className="c-pub-side-section__head">
        <h2 className="c-pub-side-section__title" id="release-relations-title">
          依赖与冲突
        </h2>
        <span className="c-pub-side-section__meta">
          {release.relationCounts.dependencies} 项依赖 ·{' '}
          {release.relationCounts.conflicts} 项冲突
        </span>
      </div>
      <div className="c-pub-side-section__body l-stack">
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
  // 内容索引与 showcase 分区共享同一锚点前缀,点击即可跳转对应分区。
  const regionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const openingPresetCount = release.contentCounts.openingPresets ?? 0;
  const presetOnly = openingPresetCount > 0
    && release.contentCounts.worldbook + release.contentCounts.character + release.contentCounts.regex === 0;
  const contentIndex = ([
    {
      label: '图片资源',
      count: release.contentCounts.assets,
      anchor: 'assets',
      icon: Images,
    },
    {
      label: '世界书',
      count: release.contentCounts.worldbook,
      anchor: 'entries',
      icon: BookOpen,
    },
    {
      label: '角色',
      count: release.contentCounts.character,
      anchor: 'entries',
      icon: UserRound,
    },
    {
      label: '正则',
      count: release.contentCounts.regex,
      anchor: 'entries',
      icon: Braces,
    },
    {
      label: '样式',
      count: release.contentCounts.styles,
      anchor: 'styles',
      icon: Paintbrush,
    },
  ] as const).filter(({ count }) => count > 0);

  return (
    <div className="c-pub-release l-container l-stack l-stack--lg">
      <nav aria-label="返回">
        <ConsumerBackLink fallbackHref={back.fallbackHref}>
          {back.label}
        </ConsumerBackLink>
      </nav>

      <header className="c-pub-hero">
        <div className="c-pub-hero__heading">
          <p className="c-pub-hero__kicker" aria-hidden="true">
            Workshop / Release
          </p>
          <div className="c-pub-hero__identity">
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
            <p className="c-pub-hero__package-id">
              作品编号：<code>{release.packageId}</code>
            </p>
          </div>
          <h1 className="c-pub-hero__title">{release.displayName}</h1>
          {release.summary.length > 0 ? (
            <p className="c-pub-hero__summary">{release.summary}</p>
          ) : null}
          <PackageTags tags={release.tags} />
        </div>
        <div className="c-pub-hero__actions">
          {presetOnly && release.availability === 'available' ? (
            <a className="c-button c-button--lg" href={`#${regionId}-opening`}>查看使用方式</a>
          ) : actions}
        </div>
        <div className="c-pub-hero__meta">
          <PublisherIdentity publisher={release.publisher} variant="compact" />
          <time dateTime={release.publishedAt}>
            {formatPublishedDate(release.publishedAt)}
          </time>
          <span>体积 {formatBytes(release.artifact.byteLength)}</span>
          <PackageDownloadCount count={downloadCount} />
        </div>
      </header>

      {contentIndex.length > 0 ? (
        <nav className="c-pub-index" aria-label="内容构成">
          {contentIndex.map(({ anchor, count, icon: Icon, label }) => (
            <a
              className="c-pub-index__item"
              href={`#${regionId}-${anchor}`}
              key={`${label}-${anchor}`}
            >
              <Icon aria-hidden="true" className="c-pub-index__icon" />
              <strong>{count}</strong>
              <span>{label}</span>
            </a>
          ))}
        </nav>
      ) : null}

      {release.availability === 'yanked' ? (
        <section className="c-empty c-pub-empty" role="status" aria-label="版本安装状态">
          <h2 className="c-empty__title">这个版本已撤回</h2>
          <p className="c-empty__description">
            不能再选择这个版本。如果已经安装，仍可卸载。
          </p>
        </section>
      ) : null}

      {openingPresetCount > 0 ? (
        <section className="c-pub-side-section" id={`${regionId}-opening`} aria-labelledby={`${regionId}-opening-title`}>
          <h2 className="c-pub-side-section__title" id={`${regionId}-opening-title`}>开局预设</h2>
          <p>含 {openingPresetCount} 份开局预设，可在开局界面选用。</p>
          <p>打开道渊角色卡的开局设置，在预设广场搜索“{release.displayName}”后选用。</p>
          {presetOnly ? <p role="status">仅含预设，无可安装内容；选用后会复制到你的开局配置。</p> : null}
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
        <div className="c-pub-hero__heading">
          <p className="c-pub-hero__kicker" aria-hidden="true">
            Workshop / Package
          </p>
          <div className="c-pub-hero__identity">
            <div className="c-pub-hero__badges">
              <PackageTypeBadge type={type} />
              <RegistryBadge tone="secondary">没有可选择版本</RegistryBadge>
            </div>
            <p className="c-pub-hero__package-id">
              作品编号：<code>{packageId}</code>
            </p>
          </div>
          <h1 className="c-pub-hero__title">{packageId}</h1>
        </div>
        <div className="c-pub-hero__actions">{actions}</div>
        <div className="c-pub-hero__meta">
          <PublisherIdentity publisher={publisher} variant="compact" />
          <PackageDownloadCount count={downloadCount} />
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
