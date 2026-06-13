/* eslint-disable @next/next/no-img-element -- Character portraits are data-provided URLs and need simple fallback-free SSR output. */
import Link from 'next/link';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { characterImageFor, displayRealmLabel, type CharacterRecord } from '../domain/character';
import { versionPath } from '../domain/characterRoute';

interface CharacterDetailViewProps {
  character: CharacterRecord;
  version: VersionKey;
}

export function CharacterDetailView({ character, version }: CharacterDetailViewProps) {
  const image = characterImageFor(character, version);
  const aliases = character.aliases.length ? character.aliases.join('、') : '别名未载';
  const summary = [character.identity, character.description, character.personality, character.ability]
    .find((value) => value && value !== aliases) ?? '简介未载';

  return (
    <main className="l-app-shell c-character-detail">
      <nav className="c-character-detail__nav" aria-label="详情导航">
        <Link href={versionPath(version)}>返回人物列表</Link>
      </nav>

      <article className="c-character-detail__body">
        <div className="c-character-detail__media">
          {image ? <img src={image} alt={character.name} /> : <div className="c-text-avatar">{character.name.slice(0, 2)}</div>}
        </div>

        <section className="c-character-detail__content" aria-labelledby="character-detail-title">
          <div className="c-character-detail__title-row">
            <h1 id="character-detail-title">{character.name}</h1>
            <span className="c-character-detail__version">{VERSION_LABELS[version]}</span>
          </div>

          <dl className="c-character-detail__facts">
            <div>
              <dt>别名</dt>
              <dd>{aliases}</dd>
            </div>
            <div>
              <dt>世界</dt>
              <dd>{character.world}</dd>
            </div>
            <div>
              <dt>宗门/势力</dt>
              <dd>{character.affiliation || '未载'}</dd>
            </div>
            <div>
              <dt>境界</dt>
              <dd>{displayRealmLabel(character.realm, character.realmTier)}</dd>
            </div>
            <div>
              <dt>性别</dt>
              <dd>{character.gender}</dd>
            </div>
          </dl>

          <section className="c-character-detail__summary" aria-label="人物设定">
            <p>{summary}</p>
            <pre>{character.rawText}</pre>
          </section>
        </section>
      </article>
    </main>
  );
}
