'use client';

/* eslint-disable @next/next/no-img-element -- Standalone detail pages render dataset image URLs directly to match modal image behavior. */
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';

import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { characterImageFor, type CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import { loreIndexPath } from '../domain/loreRoute';
import { InfoGrid, MarkdownSection } from './CharacterDetailContent';
import { ShareButton } from './ShareButton';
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

export function StandaloneCharacterPage({
  character,
  version,
  navigationCharacters,
}: {
  character: CharacterRecord;
  version: VersionKey;
  navigationCharacters: CharacterRecord[];
}) {
  const charImage = characterImageFor(character, version);
  const characterNames = navigationCharacters.flatMap((item) => [item.name, ...item.aliases.filter(Boolean)]);
  const characterLinks = navigationCharacters.map((item) => ({
    terms: [item.name, ...item.aliases.filter(Boolean)],
    href: characterPath(version, item.name),
  }));
  const excludedNames = new Set([character.name, ...character.aliases.filter(Boolean)]);
  const identityLabel = character.identity || character.position || character.affiliation || '未载身份';

  const imageAspect = character.imageSize?.width && character.imageSize?.height
    ? character.imageSize.width / character.imageSize.height
    : 2 / 3;

  const mediaStyle = {
    '--character-image-aspect': imageAspect.toString(),
  } as React.CSSProperties;

  const currentIndex = navigationCharacters.findIndex(
    (item) => item.name === character.name || item.id === character.id
  );
  const prevChar = currentIndex > 0 ? navigationCharacters[currentIndex - 1] : null;
  const nextChar = currentIndex >= 0 && currentIndex < navigationCharacters.length - 1
    ? navigationCharacters[currentIndex + 1]
    : null;


  return (
    <>
      <header className="c-header">
        <div className="c-header__row c-header__row--nav">
          <div className="c-header__container">
            <span className="c-header__title">《道渊》WIKI</span>
            <NavigationMenu>
              <NavigationMenuList className="gap-2">
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link href={versionPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                      主页
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link href={versionPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                      人物列表
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link href={loreIndexPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                      设定集
                    </Link>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <Link href="/changelog" className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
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
                  <BreadcrumbLink className="cursor-default hover:text-muted-foreground">WIKI</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link href={versionPath(version)}>角色</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{character.name}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </div>
      </header>

      <main className="l-app-shell c-character-detail" aria-label={`${character.name} 详情页`}>
        <div className="c-character-detail__stage">
          <article className="c-character-detail__shell">
            <aside className="c-character-detail__portrait-panel" aria-label={`${character.name} 立绘`}>
              <div className="c-character-detail__portrait-frame" style={charImage ? mediaStyle : undefined}>
                {charImage ? (
                  <>
                    <div className="c-character-detail__portrait-glow" style={{ backgroundImage: `url(${charImage})` }} />
                    <img src={charImage} alt={character.name} />
                  </>
                ) : (
                  <div className="c-text-avatar c-text-avatar--large">{character.name.slice(0, 2)}</div>
                )}
              </div>
            </aside>

            <section className="c-character-detail__reader-panel" aria-labelledby="character-detail-title">
              <div className="c-character-detail__hero">
                <div className="c-character-detail__title-stack">
                  <div className="c-character-detail__meta-badges" aria-label="角色属性">
                    <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                    <Badge variant="outline">{character.world || '未知世界'}</Badge>
                  </div>
                  <div className="c-character-detail__title-row">
                    <h1 id="character-detail-title">{character.name}</h1>
                    <span className="c-character-card__gender-symbol" aria-label={`性别：${character.gender}`} title={`性别：${character.gender}`}>
                      {{ 男: '♂', 女: '♀', 未知: '?' }[character.gender] ?? '?'}
                    </span>
                  </div>
                  <p>{identityLabel}</p>
                </div>

                <ShareButton
                  characterName={character.name}
                  version={version}
                  triggerClassName="c-icon-button c-character-detail__share-trigger"
                />
              </div>

              <InfoGrid character={character} />
              <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
                <div className="c-character-detail__separator-line" />
                <span className="c-character-detail__separator-icon">✦</span>
                <div className="c-character-detail__separator-line" />
              </div>
              <MarkdownSection
                value={character.rawText}
                characterNames={characterNames}
                excludeNames={excludedNames}
                characterLinks={characterLinks}
              />

              {(prevChar || nextChar) && (
                <div className="c-character-detail__bottom-nav" role="navigation" aria-label="人物导航">
                  {prevChar ? (
                    <Link
                      href={characterPath(version, prevChar.name)}
                      prefetch={true}
                      className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
                    >
                      <span className="c-character-detail__bottom-nav-label">上一位</span>
                      <span className="c-character-detail__bottom-nav-name">{prevChar.name}</span>
                    </Link>
                  ) : (
                    <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
                      <span className="c-character-detail__bottom-nav-label">上一位</span>
                      <span className="c-character-detail__bottom-nav-name">无</span>
                    </div>
                  )}
                  {nextChar ? (
                    <Link
                      href={characterPath(version, nextChar.name)}
                      prefetch={true}
                      className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
                    >
                      <span className="c-character-detail__bottom-nav-label">下一位</span>
                      <span className="c-character-detail__bottom-nav-name">{nextChar.name}</span>
                    </Link>
                  ) : (
                    <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
                      <span className="c-character-detail__bottom-nav-label">下一位</span>
                      <span className="c-character-detail__bottom-nav-name">无</span>
                    </div>
                  )}
                </div>
              )}
            </section>
          </article>
        </div>
      </main>
    </>
  );
}
