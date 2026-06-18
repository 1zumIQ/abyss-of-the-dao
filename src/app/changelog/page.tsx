/* eslint-disable @next/next/no-img-element -- Portraits use direct R2 CDN URLs and need standard loading. */
import Link from 'next/link';
import rawChangelogData from '../../gen/changelog.json';
import { Badge } from '@/components/ui/badge';
import { ChangelogCharacterLink } from '@/components/ChangelogCharacterLink';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuLink,
} from '@/components/ui/navigation-menu';
import { DEFAULT_VERSION_KEY, CONCRETE_VERSION_KEYS, type VersionKey, VERSION_LABELS } from '../../config/versions';
import { versionPath, characterPath } from '../../domain/characterRoute';

interface ChangelogItem {
  version: string;
  label: string;
  added: Array<{
    name: string;
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
  }>;
  removed: Array<{
    name: string;
  }>;
  updated: Array<{
    name: string;
    image?: {
      oldThumb: string;
      newThumb: string;
    };
    settings: Array<{
      field: string;
      oldValue: string;
      newValue: string;
    }>;
    textUpdatedFields: string[];
    gender: string;
    realm: string;
    realmTier: string;
    affiliation: string;
    imageThumb: string;
  }>;
}

const changelogData = rawChangelogData as ChangelogItem[];

export const metadata = {
  title: '《道渊》版本更新日志',
  description: '《道渊》人物小全的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

function getPreviousVersionKey(version: string): VersionKey | undefined {
  const currentIndex = CONCRETE_VERSION_KEYS.indexOf(version as VersionKey);
  if (currentIndex > 0) {
    return CONCRETE_VERSION_KEYS[currentIndex - 1];
  }
  return undefined;
}

type ChangelogCharacterLink = {
  href: import('next').Route;
  as: import('next').Route;
};

function characterPathWithModal(version: VersionKey, name: string): ChangelogCharacterLink {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  return {
    href: `/changelog/(..)${version}/characters/${encodeURIComponent(name)}` as import('next').Route,
    as: canonicalPath,
  };
}

export default function ChangelogPage() {
  const textFieldsLabels: Record<string, string> = {
    description: '基本描述',
    identity: '身份设定',
    position: '所处位置',
    appearance: '容貌外表',
    personality: '性格特点',
    ability: '功法能力',
    deeds: '生平事迹',
  };

  return (
    <>
      {/* Top navigation matching character detail page */}
      <header className="c-header">
        <div className="c-header__row c-header__row--nav">
          <div className="c-header__container">
            <span className="c-header__title">《道渊》WIKI</span>
            <NavigationMenu>
              <NavigationMenuList className="gap-2">
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link
                      href={versionPath(DEFAULT_VERSION_KEY)}
                      className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    >
                      主页
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link
                      href={versionPath(DEFAULT_VERSION_KEY)}
                      className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    >
                      人物列表
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <span className="px-3 py-1.5 text-sm font-medium text-muted-foreground cursor-not-allowed">
                    设定集
                  </span>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link
                      href="/changelog"
                      className="px-3 py-1.5 text-sm font-medium transition-colors"
                      style={{ color: 'var(--gold-bright)' }}
                    >
                      Changelog
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
              </NavigationMenuList>
            </NavigationMenu>
          </div>
        </div>
        <div className="c-header__row c-header__row--breadcrumbs">
          <div className="c-header__container">
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink className="cursor-default hover:text-muted-foreground">
                    WIKI
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>更新日志</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </div>
      </header>

      {/* Main layout matching character detail page container */}
      <main className="l-app-shell c-character-detail c-changelog-page" aria-label="更新日志">
        <div className="c-character-detail__stage">
          <div className="c-character-detail__reader-panel" style={{ minHeight: 'auto' }}>
            <div className="c-character-detail__hero">
              <div className="c-character-detail__title-stack">
                <div className="c-character-detail__meta-badges" aria-label="页面属性">
                  <Badge variant="secondary">WIKI TOOL</Badge>
                  <Badge variant="outline">Changelog</Badge>
                </div>
                <div className="c-character-detail__title-row">
                  <h1 id="changelog-title">版本更新日志</h1>
                </div>
                <p>
                  自动追踪与记录《道渊》多版本人物设定的演更，包含角色的新增、下线、境界或宗门变更、以及原画/头像的更迭。
                </p>
              </div>
            </div>

            <div
              className="c-character-detail__separator"
              role="separator"
              aria-orientation="horizontal"
            >
              <div className="c-character-detail__separator-line" />
              <span className="c-character-detail__separator-icon">✦</span>
              <div className="c-character-detail__separator-line" />
            </div>

            {/* Timeline layout wrapper */}
            <div className="c-changelog__layout">
              {/* Sticky Sidebar directory */}
              <aside className="c-changelog__sidebar">
                <div className="c-changelog__sidebar-inner">
                  <span className="c-changelog__sidebar-title">版本目录</span>
                  <nav className="c-changelog__nav-list">
                    {changelogData.map((item) => (
                      <a
                        key={item.version}
                        href={`#version-${item.version}`}
                        className="c-changelog__nav-link"
                      >
                        <span className="c-changelog__nav-dot" />
                        <span className="c-changelog__nav-text">{item.label} 版本</span>
                      </a>
                    ))}
                  </nav>
                </div>
              </aside>

              {/* Main timeline content column */}
              <div className="c-changelog__content">
                <div className="c-changelog__timeline">
                  {changelogData.map((item) => {
                    const addedCount = item.added.length;
                    const removedCount = item.removed.length;
                    const updatedCount = item.updated.length;

                    return (
                      <div className="c-changelog__item" id={`version-${item.version}`} key={item.version}>
                        <div className="c-changelog__header">
                          <h2 className="c-changelog__version">{item.label} 版本</h2>
                      <div className="c-changelog__stats">
                        {addedCount > 0 && (
                          <span className="c-changelog__badge c-changelog__badge--added">
                            新增 {addedCount}
                          </span>
                        )}
                        {removedCount > 0 && (
                          <span className="c-changelog__badge c-changelog__badge--removed">
                            下线 {removedCount}
                          </span>
                        )}
                        {updatedCount > 0 && (
                          <span className="c-changelog__badge c-changelog__badge--updated">
                            更新 {updatedCount}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Added characters */}
                    {addedCount > 0 && (
                      <div className="c-changelog__section">
                        <h3 className="c-changelog__section-title">新增人物</h3>
                        <div className="c-changelog__grid">
                          {item.added.map((char) => (
                            <div className="c-changelog__card" key={char.name}>
                              <div className="c-changelog__card-media">
                                {char.imageThumb ? (
                                  <ChangelogCharacterLink
                                    {...characterPathWithModal(item.version as VersionKey, char.name)}
                                    scroll={false}
                                    className="block w-full h-full"
                                  >
                                    <img
                                      src={char.imageThumb}
                                      alt={char.name}
                                      className="c-changelog__card-img transition-opacity hover:opacity-85"
                                      loading="lazy"
                                    />
                                  </ChangelogCharacterLink>
                                ) : (
                                  <div className="w-full h-full bg-neutral-900" />
                                )}
                              </div>
                              <div className="c-changelog__card-body">
                                <div className="c-changelog__card-name">
                                  <ChangelogCharacterLink
                                    {...characterPathWithModal(item.version as VersionKey, char.name)}
                                    scroll={false}
                                    className="hover:text-primary transition-colors"
                                  >
                                    {char.name}
                                  </ChangelogCharacterLink>
                                </div>
                                <div className="c-changelog__card-meta">
                                  <span className="c-changelog__card-tag">{char.gender}</span>
                                  <span className="c-changelog__card-tag">{char.realm}</span>
                                </div>
                                <div className="c-changelog__card-meta">
                                  <span className="c-changelog__card-tag">{char.affiliation}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Removed characters */}
                    {removedCount > 0 && (
                      <div className="c-changelog__section">
                        <h3 className="c-changelog__section-title">隐藏/下线人物</h3>
                        <div className="c-changelog__removed-list">
                          {item.removed.map((char) => {
                            const prevVersion = getPreviousVersionKey(item.version);
                            return prevVersion ? (
                              <ChangelogCharacterLink
                                key={char.name}
                                {...characterPathWithModal(prevVersion, char.name)}
                                scroll={false}
                                title={`在下线前的 ${VERSION_LABELS[prevVersion]} 版本中查看详情`}
                                className="c-changelog__removed-item hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                              >
                                {char.name}
                              </ChangelogCharacterLink>
                            ) : (
                              <span className="c-changelog__removed-item" key={char.name}>
                                {char.name}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Updated characters */}
                    {updatedCount > 0 && (
                      <div className="c-changelog__section">
                        <h3 className="c-changelog__section-title">设定与图片更迭</h3>
                        <div className="c-changelog__update-list">
                          {item.updated.map((char) => {
                            const prevVersion = getPreviousVersionKey(item.version);
                            const oldVersionLink = prevVersion ? characterPathWithModal(prevVersion, char.name) : undefined;
                            const newVersionLink = characterPathWithModal(item.version as VersionKey, char.name);
                            const oldComparisonImage = char.image?.oldThumb;
                            const newComparisonImage = char.image?.newThumb;

                            return (
                              <div className="c-changelog__update-item" key={char.name}>
                                <div className="c-changelog__update-media">
                                  {char.imageThumb ? (
                                    <ChangelogCharacterLink
                                      {...newVersionLink}
                                      scroll={false}
                                      className="block w-full h-full"
                                    >
                                      <img
                                        src={char.imageThumb}
                                        alt={char.name}
                                        className="c-changelog__update-img transition-opacity hover:opacity-85"
                                        loading="lazy"
                                      />
                                    </ChangelogCharacterLink>
                                  ) : (
                                    <div className="w-full h-full bg-neutral-900" />
                                  )}
                                </div>
                                <div className="c-changelog__update-content">
                                  <div className="c-changelog__update-name">
                                    <ChangelogCharacterLink
                                      {...newVersionLink}
                                      scroll={false}
                                      className="hover:text-primary transition-colors"
                                    >
                                      {char.name}
                                    </ChangelogCharacterLink>
                                  </div>
                                  <div className="c-changelog__update-details">
                                    <div className="c-changelog__update-info">
                                      {/* Attribute changes */}
                                      {char.settings &&
                                        char.settings.map((setting, sIdx) => (
                                          <div className="c-changelog__setting-change" key={sIdx}>
                                            <span className="c-changelog__setting-label">
                                              {setting.field}:
                                            </span>
                                            <span className="c-changelog__setting-value">
                                              {setting.oldValue}
                                            </span>
                                            <span className="c-changelog__setting-arrow">➔</span>
                                            <span className="c-changelog__setting-value">
                                              {setting.newValue}
                                            </span>
                                          </div>
                                        ))}

                                      {/* Text description updates */}
                                      {char.textUpdatedFields && char.textUpdatedFields.length > 0 && (
                                        <div className="c-changelog__text-updated">
                                          <span className="c-changelog__setting-label">
                                            人物设定更新:
                                          </span>
                                          <div className="flex flex-wrap gap-1">
                                            {char.textUpdatedFields.map((field) => (
                                              <span className="c-changelog__text-tag" key={field}>
                                                {textFieldsLabels[field] || field}
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    {/* Image change comparison */}
                                    {char.image && oldComparisonImage && newComparisonImage && (
                                      <div className="c-changelog__img-change">
                                        <span className="c-changelog__img-label">人物原画更新:</span>
                                        <div className="c-changelog__img-comparison">
                                          <div className="c-changelog__compare-avatar c-changelog__compare-avatar--old hover:opacity-100 transition-all">
                                            {oldVersionLink ? (
                                              <ChangelogCharacterLink
                                                {...oldVersionLink}
                                                scroll={false}
                                                title={`在 ${prevVersion ? VERSION_LABELS[prevVersion] : ''} 版本中查看`}
                                                className="block w-full h-full"
                                              >
                                                <img
                                                  src={oldComparisonImage}
                                                  alt="旧版原画"
                                                  className="c-changelog__compare-img"
                                                  loading="lazy"
                                                />
                                              </ChangelogCharacterLink>
                                            ) : (
                                              <img
                                                src={oldComparisonImage}
                                                alt="旧版原画"
                                                className="c-changelog__compare-img"
                                                loading="lazy"
                                              />
                                            )}
                                          </div>
                                          <span className="c-changelog__img-arrow">➔</span>
                                          <div className="c-changelog__compare-avatar hover:border-[rgba(211,177,99,0.6)] transition-all">
                                            <ChangelogCharacterLink
                                              {...newVersionLink}
                                              scroll={false}
                                              title={`在 ${VERSION_LABELS[item.version as VersionKey]} 版本中查看`}
                                              className="block w-full h-full"
                                            >
                                              <img
                                                src={newComparisonImage}
                                                alt="新版原画"
                                                className="c-changelog__compare-img"
                                                loading="lazy"
                                              />
                                            </ChangelogCharacterLink>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  </main>
    </>
  );
}
