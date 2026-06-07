import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { displayRealmLabel } from '../domain/character';
import type { CharacterRecord, ImageVersion } from '../domain/character';

interface CharacterCardProps {
  character: CharacterRecord;
  imageVersion: ImageVersion;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: CharacterRecord) => void;
}

function imageFor(character: CharacterRecord, version: ImageVersion): string {
  return character.images[version] || character.images[version === 'v50' ? 'v49' : 'v50'];
}

export function CharacterCard({ character, imageVersion, favorite, onToggleFavorite, onOpen }: CharacterCardProps) {
  const image = imageFor(character, imageVersion);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [character.name, image]);

  return (
    <article className="character-card" data-testid={`character-card-${character.name}`}>
      <button type="button" className="card-open" aria-label={`查看 ${character.name} 详情`} onClick={() => onOpen(character)}>
        {image && !imageFailed ? <img src={image} alt={character.name} onError={() => setImageFailed(true)} /> : <div className="text-avatar">{character.name.slice(0, 2)}</div>}
        <div className="card-body">
          <h2>{character.name}</h2>
          <p>{character.affiliation || '宗门/势力未载'}</p>
          <div className="badges">
            <Badge variant="outline">{character.gender}</Badge>
            <Badge variant="outline">{character.world}</Badge>
            <Badge variant="outline">{displayRealmLabel(character.realm, character.realmTier)}</Badge>
          </div>
        </div>
      </button>
      <Button type="button" variant="ghost" size="icon" className={favorite ? 'favorite active' : 'favorite'} aria-label={favorite ? `取消收藏 ${character.name}` : `收藏 ${character.name}`} onClick={() => onToggleFavorite(character.name)}>
        <Heart aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
      </Button>
    </article>
  );
}
