'use client';

/* eslint-disable @next/next/no-img-element -- Standalone detail pages render dataset image URLs directly to match modal image behavior. */
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { characterImageFor, displayRealmLabel, type CharacterRecord } from '../domain/character';
import { versionPath } from '../domain/characterRoute';
import { InfoGrid, MarkdownSection } from './CharacterDetailContent';
import { ShareButton } from './ShareButton';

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
    <main className="l-app-shell c-character-detail" aria-label={`${character.name} 详情页`}>
      <div className="c-character-detail__stage">
        <nav className="c-character-detail__nav" aria-label="详情导航">
          <Button asChild variant="outline" size="sm" className="c-character-detail__back-btn">
            <Link href={versionPath(version)}>
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              返回人物列表
            </Link>
          </Button>
          <div className="c-character-detail__nav-meta" aria-label="当前详情版本">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{character.world || '未知世界'}</Badge>
          </div>
        </nav>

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
                <div className="c-character-detail__title-row">
                  <h1 id="character-detail-title">{character.name}</h1>
                  <span className="c-character-card__gender-symbol" aria-label={`性别：${character.gender}`} title={`性别：${character.gender}`}>
                    {{ 男: '♂', 女: '♀', 未知: '?' }[character.gender] ?? '?'}
                  </span>
                  <span className="c-character-modal__version-tag c-character-modal__version-tag--static">
                    {VERSION_LABELS[version]}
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
            <Separator className="c-character-detail__separator" />
            <MarkdownSection
              value={character.rawText}
              characterNames={characterNames}
              excludeNames={excludedNames}
              onNavigate={() => {}}
              linkCharacters={false}
            />
          </section>
        </article>
      </div>
    </main>
  );
}
