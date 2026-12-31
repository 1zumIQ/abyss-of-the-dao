'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { workshopPackageLocalNameOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  BookOpen,
  FileCode,
  Library,
  Braces,
  Images,
  Paintbrush,
  UserRound,
} from 'lucide-react';
import type { Route } from 'next';
import { useContext, useId, type ReactNode } from 'react';

import { formatBytes } from '@daoyuan/ui/format-bytes';
import { formatPublishedDate, interpretedReleaseTarget } from '@daoyuan/registry/domain/presentation';
import type {
  ConsumerExactReleaseV1,
  ConsumerPackagePageV1,
} from '@daoyuan/registry/domain/public-index-query';
import { InPageAnchor } from '@daoyuan/ui/in-page-anchor';
import { Notice } from '@daoyuan/ui/notice';
import { ENTRY_KIND_ORDER, entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { PackageTypeBadge } from '@daoyuan/release-presentation/ui/PackageTypeBadge';
import { PackageDownloadCount } from '@daoyuan/registry/ui/PackageDownloadCount';
import { PackageTags } from '@daoyuan/release-presentation/ui/PackageTags';
import { PublisherIdentity } from '../PublisherIdentity';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { ReleaseHistory } from '@daoyuan/registry/ui/ReleaseHistory';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import { ConsumerBackLink } from '../ConsumerBackLink';
import { ReleaseShowcase } from './ReleaseShowcase';
import { PackageHeroCover } from '../PackageCardMedia';
import { PACKAGE_COVER_UNAVAILABLE, type PackageCoverState } from '../use-package-cover';

type ConsumerHistory = ConsumerPackagePageV1['history'];

interface ReleaseBackDestination {
  fallbackHref: Route;
  label: string;
}

function RelationsPanel({ release }: Readonly<{
  release: ConsumerExactReleaseV1;
}>) {
  const t = useTranslations(registryMessages);
  const coreVersion = useContext(ConsumerRegistryActionsContext)?.coreVersion;
  const groups = [
    ['dependency', t("dependency"), release.relations.dependencies],
    ['conflict', t("conflict"), release.relations.conflicts],
  ] as const;
  return (
    <section
      className="c-pub-side-section c-pub-relations-panel"
      aria-labelledby="release-relations-title"
    >
      <div className="c-pub-side-section__head">
        <h2 className="c-pub-side-section__title" id="release-relations-title">
          {t("dependencies_and_conflicts")}</h2>
        <span className="c-pub-side-section__meta">
          {release.relationCounts.dependencies} {t("dependencies")}{' '}
          {release.relationCounts.conflicts} {t("conflicts")}</span>
      </div>
      <div className="c-pub-side-section__body l-stack">
        <div className="c-pub-relations">
          {groups.map(([kind, title, relations]) => (
            <section data-relation={kind} key={kind}>
              <h3>{title}</h3>
              {relations.length === 0 ? <p>{t("none")}</p> : (
                <dl>
                  {relations.map((relation) => {
                    const owners = interpretedReleaseTarget(kind, relation, coreVersion);
                    return <div key={relation.targetId}>
                      <dt>
                        <code>{relation.targetId}</code>
                        {owners && <> {t("read_as_value", { value1: owners })}</>}
                      </dt>
                      <dd><code>{relation.range}</code></dd>
                    </div>;
                  })}
                </dl>
              )}
            </section>
          ))}
        </div>
        {release.relations.truncated ? (
          <p className="c-pub-note">{t("more_relations_will_appear_in_the_local_preview")}</p>
        ) : null}
      </div>
    </section>
  );
}

export function ReleaseView({
  actions,
  back,
  cover = PACKAGE_COVER_UNAVAILABLE,
  downloadCount,
  history,
  initialContent,
  isLatest,
  links = null,
  release,
}: Readonly<{
  actions: ReactNode;
  back: ReleaseBackDestination;
  /** The directory card's cover for this package; the placeholder art when omitted. */
  cover?: PackageCoverState;
  downloadCount: number | null;
  history: ConsumerHistory;
  initialContent?: unknown;
  isLatest: boolean;
  /** Links and secondary actions beside the package's facts; none when omitted. */
  links?: ReactNode;
  release: ConsumerExactReleaseV1;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const latestAvailableVersion = history.releases.find(({ availability }) => (
    availability === 'available'
  ))?.version ?? null;
  // The content index and showcase sections share an anchor prefix for direct navigation.
  const regionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const openingPresetCount = release.contentCounts.openingPresets ?? 0;
  const presetOnly = openingPresetCount > 0
    && ENTRY_KIND_ORDER.every((kind) => release.contentCounts[kind] === 0);
  const contentIndex = ([
    {
      label: t("image_assets"),
      count: release.contentCounts.assets,
      anchor: 'assets',
      icon: Images,
    },
    {
      label: entryKindLabel('worldbook', locale),
      count: release.contentCounts.worldbook,
      anchor: 'entries',
      icon: BookOpen,
    },
    {
      label: entryKindLabel('character', locale),
      count: release.contentCounts.character,
      anchor: 'entries',
      icon: UserRound,
    },
    {
      label: entryKindLabel('regex', locale),
      count: release.contentCounts.regex,
      anchor: 'entries',
      icon: Braces,
    },
    {
      label: entryKindLabel('script', locale),
      count: release.contentCounts.script,
      anchor: 'entries',
      icon: FileCode,
    },
    {
      label: entryKindLabel('style', locale),
      count: release.contentCounts.styles,
      anchor: 'styles',
      icon: Paintbrush,
    },
    {
      label: entryKindLabel('openingPreset', locale),
      count: openingPresetCount,
      anchor: 'opening',
      icon: Library,
    },
  ] as const).filter(({ count }) => count > 0);

  return (
    <div className="c-pub-release l-container l-stack l-stack--lg">
      <nav aria-label={t("back")}>
        <ConsumerBackLink fallbackHref={back.fallbackHref}>
          {back.label}
        </ConsumerBackLink>
      </nav>

      <header className="c-pub-hero c-pub-hero--package">
        <PackageHeroCover
          cover={cover}
          packageId={release.packageId}
          title={release.displayName}
        />
        <div className="c-pub-hero__heading">
          <div className="c-pub-hero__badges">
            <PackageTypeBadge type={release.type} />
            <Badge multiline variant="outline">v{release.version}</Badge>
            {release.availability === 'yanked' ? (
              <Badge variant="secondary">{t("withdrawn")}</Badge>
            ) : isLatest ? (
              <Badge variant="secondary">{t("current_version")}</Badge>
            ) : (
              <Badge variant="secondary">{t("historical_version")}</Badge>
            )}
          </div>
          <h1 className="c-pub-hero__title">{release.displayName}</h1>
          {release.summary.length > 0 ? (
            <p className="c-pub-hero__summary">{release.summary}</p>
          ) : null}
          <PackageTags tags={release.tags} />
          <p className="c-pub-hero__package-id">
            <span>{t("package_id")}</span>
            <code title={release.packageId}>{workshopPackageLocalNameOf(release.packageId)}</code>
          </p>
        </div>
        <div className="c-pub-hero__meta">
          <PublisherIdentity publisher={release.publisher} variant="compact" />
          <time dateTime={release.publishedAt}>
            {formatPublishedDate(release.publishedAt, locale)}
          </time>
          <span>{t("size")} {formatBytes(release.artifact.byteLength, locale)}</span>
          <PackageDownloadCount count={downloadCount} />
          {links}
        </div>
        <div className="c-pub-hero__bar">
          <div className="c-pub-hero__actions">
            {presetOnly && release.availability === 'available' ? (
              <Button asChild size="lg"><InPageAnchor targetId={`${regionId}-opening`}>{t("view_usage")}</InPageAnchor></Button>
            ) : actions}
          </div>
          {contentIndex.length > 0 ? (
            <nav className="c-pub-index" aria-label={t("content_breakdown")}>
              {contentIndex.map(({ anchor, count, icon: Icon, label }) => (
                <InPageAnchor
                  className="c-pub-index__item"
                  targetId={`${regionId}-${anchor}`}
                  key={`${label}-${anchor}`}
                >
                  <Icon aria-hidden="true" className="c-pub-index__icon" />
                  <strong>{count}</strong>
                  <span>{label}</span>
                </InPageAnchor>
              ))}
            </nav>
          ) : null}
        </div>
      </header>

      {release.availability === 'yanked' ? (
        <Notice role="status" title={t("this_version_was_withdrawn")} tone="warning">
          {t("this_version_cannot_be_installed_again_existing_installations_remain_u")}</Notice>
      ) : null}

      {/* A historical release that conflicts with a card component stays listed, with a compatibility notice. */}
      {release.relations.ineligibleComponentIds.length > 0 ? (
        <Notice role="status" title={t("historical_conflicts")} tone="warning">
          {t("conflicts_with_retired_card_components_value", {
            value1: release.relations.ineligibleComponentIds.join(', '),
          })}
        </Notice>
      ) : null}

      <div className="c-pub-release__layout">
        <div className="c-pub-release__content">
          <ReleaseShowcase
            key={`${release.packageId}@${release.version}`}
            packageId={release.packageId}
            initialContent={initialContent}
            availability={release.availability}
            packageName={release.displayName}
            packageCover={cover.status === 'ready' ? cover.thumbnail : null}
            presetOnly={presetOnly}
            version={release.version}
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

export function PackageWithoutInstallableReleaseView({
  actions,
  back,
  cover = PACKAGE_COVER_UNAVAILABLE,
  downloadCount,
  history,
  links = null,
  packageId,
  publisher,
  type,
}: Readonly<{
  actions: ReactNode;
  back: ReleaseBackDestination;
  cover?: PackageCoverState;
  downloadCount: number | null;
  history: ConsumerHistory;
  links?: ReactNode;
  packageId: string;
  publisher: ConsumerPackagePageV1['detail']['publisher'];
  type: WorkshopPackageType;
}>) {
  const t = useTranslations(registryMessages);
  return (
    <div className="c-pub-release l-container l-stack l-stack--lg">
      <nav aria-label={t("back")}>
        <ConsumerBackLink fallbackHref={back.fallbackHref}>
          {back.label}
        </ConsumerBackLink>
      </nav>
      <header className="c-pub-hero c-pub-hero--package">
        <PackageHeroCover
          cover={cover}
          packageId={packageId}
          title={workshopPackageLocalNameOf(packageId)}
        />
        <div className="c-pub-hero__heading">
          <div className="c-pub-hero__badges">
            <PackageTypeBadge type={type} />
          </div>
          <h1 className="c-pub-hero__title">{workshopPackageLocalNameOf(packageId)}</h1>
        </div>
        <div className="c-pub-hero__meta">
          <PublisherIdentity publisher={publisher} variant="compact" />
          <PackageDownloadCount count={downloadCount} />
          {links}
        </div>
        <div className="c-pub-hero__bar">
          <div className="c-pub-hero__actions">{actions}</div>
        </div>
      </header>
      <section className="c-empty" role="status">
        <h2 className="c-empty__title">{t("no_selectable_versions")}</h2>
        <p className="c-empty__description">
          {t("you_can_view_version_history_but_these_versions_cannot_be_installed_or")}</p>
      </section>
      <ReleaseHistory
        history={history}
        selectedVersion={null}
        latestAvailableVersion={null}
      />
    </div>
  );
}
