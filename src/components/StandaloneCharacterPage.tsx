'use client';

/* eslint-disable @next/next/no-img-element -- Standalone detail pages render dataset image URLs directly to match modal image behavior. */
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';

import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { characterImageFor, displayRealmLabel, type CharacterRecord } from '../domain/character';
import { versionPath } from '../domain/characterRoute';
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
  const excludedNames = new Set([character.name, ...character.aliases.filter(Boolean)]);
  const identityLabel = character.identity || character.position || character.affiliation || '未载身份';
  const realmLabel = displayRealmLabel(character.realm, character.realmTier);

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
                  <span className="px-3 py-1.5 text-sm font-medium text-muted-foreground cursor-not-allowed">
                    设定集
                  </span>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <span className="px-3 py-1.5 text-sm font-medium text-muted-foreground cursor-not-allowed">
                    Changelog
                  </span>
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
              <div className="c-character-detail__portrait-frame">
                {charImage ? (
                  <>
                    <div className="c-character-detail__portrait-glow" style={{ backgroundImage: `url(${charImage})` }} />
                    <img src={charImage} alt={character.name} />
                  </>
                ) : (
                  <div className="c-text-avatar c-text-avatar--large">{character.name.slice(0, 2)}</div>
                )}
              </div>
              <div className="c-character-detail__portrait-caption">
                <span>{identityLabel}</span>
                <strong>{realmLabel}</strong>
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
                onNavigate={() => { }}
                linkCharacters={false}
              />
            </section>
          </article>
        </div>
      </main>
    </>
  );
}

