import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CharacterRecord, ImageVersion } from '../domain/character';

interface CharacterModalProps {
  character: CharacterRecord;
  imageVersion: ImageVersion;
  onClose: () => void;
}

function imageFor(character: CharacterRecord, version: ImageVersion): string {
  return character.images[version] || character.images[version === 'v50' ? 'v49' : 'v50'];
}

export function CharacterModal({ character, imageVersion, onClose }: CharacterModalProps) {
  const image = imageFor(character, imageVersion);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [character.name, image]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="character-modal" role="dialog" aria-modal="true" aria-label={character.name} onMouseDown={(event) => event.stopPropagation()}>
        <button type="button" className="icon-button modal-close" aria-label="关闭详情" onClick={onClose}>
          <X aria-hidden="true" size={20} />
        </button>
        <div className="modal-media">{image && !imageFailed ? <img src={image} alt={character.name} onError={() => setImageFailed(true)} /> : <div className="text-avatar large">{character.name.slice(0, 2)}</div>}</div>
        <div className="modal-content">
          <h2>{character.name}</h2>
          <InfoGrid character={character} />
          <TextSection title="外貌" value={character.appearance} />
          <TextSection title="性格" value={character.personality} />
          <TextSection title="功法/能力" value={character.ability} />
          <TextSection title="事迹" value={character.deeds} />
          <details className="raw-section" open>
            <summary>原始设定</summary>
            <pre>{character.rawText}</pre>
          </details>
        </div>
      </section>
    </div>
  );
}

function InfoGrid({ character }: { character: CharacterRecord }) {
  const rows = [
    ['别名', character.aliases.join('、')],
    ['性别', character.gender],
    ['世界', character.world],
    ['身份', character.identity],
    ['职位', character.position],
    ['种族', character.race],
    ['境界', character.realm || character.realmTier],
    ['启用状态', character.enabled ? '启用' : '未启用'],
  ].filter(([, value]) => value);

  return (
    <dl className="info-grid">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function TextSection({ title, value }: { title: string; value: string }) {
  if (!value) return null;
  return (
    <section className="text-section">
      <h3>{title}</h3>
      <p>{value}</p>
    </section>
  );
}
