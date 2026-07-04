/* eslint-disable @next/next/no-img-element -- Data-driven portraits need native load failure handling. */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { characterImageFor, characterPortraitAssetFor, displayRealmLabel, hasFemalePortraitVariant } from '../domain/character';
import { characterPath } from '../domain/characterRoute';
import type { CharacterRecord, PortraitVariant } from '../domain/character';
import type { VersionKey } from '../config/versions';
import { FavoriteButton } from './FavoriteButton';
import { CharacterGenderSymbol } from './CharacterGenderSymbol';

export type CharacterPrefetchTrigger = 'viewport' | 'intent';

interface CharacterCardProps {
  character: CharacterRecord;
  version: VersionKey;
  favorite: boolean;
  onToggleFavorite: (name: string) => void;
  onOpen: (character: CharacterRecord) => void;
  onPrefetch?: (character: CharacterRecord, trigger: CharacterPrefetchTrigger) => void;
  routeTarget?: {
    href: import('next').Route;
    displayPath?: import('next').Route;
  };
  portraitVariant?: PortraitVariant;
  deferImage?: boolean;
  imageLoading?: 'eager' | 'lazy';
}

const summaryFieldOrder = ['description', 'identity', 'position', 'appearance', 'personality', 'ability', 'deeds'] as const;
const summaryLabels = new Set(['身份', '职位', '职业', '称号', '地位', '外貌', '外观', '外貌描述', '性格', '性格特质', '特点', '特征', '能力', '核心能力', '现状']);
const metadataLabels = new Set(['姓名', '名称', '名字', '别名', '年龄', '性别', '种族', '灵根', '境界', '修为', '宗门', '宗门/势力', '所属宗门', '所属势力', '世界', '贞洁']);

function cleanSummaryText(value: string | undefined): string {
  return (value ?? '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^[\s\-·*]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUsefulSummary(value: string, affiliation: string): boolean {
  if (!value || value === '未知' || value === '未载') return false;
  return value !== affiliation;
}

function isSectionHeading(value: string): boolean {
  return /^(角色信息|角色外观|人物设定|功法\/能力|能力与手段|性格与心理|身份地位\/事迹|宗门地位\/事迹|地位事迹)$/.test(value);
}

function summaryFromRawText(rawText: string, affiliation: string): string {
  const fallbackLines: string[] = [];

  for (const rawLine of rawText.split(/\n+/)) {
    const line = cleanSummaryText(rawLine);
    if (!line || isSectionHeading(line)) continue;
    if (/[：:]$/.test(line)) continue;

    const labelMatch = line.match(/^([^:：]{1,12})[:：]\s*(.+)$/);
    if (!labelMatch) {
      if (isUsefulSummary(line, affiliation)) fallbackLines.push(line);
      continue;
    }

    const label = cleanSummaryText(labelMatch[1]);
    const value = cleanSummaryText(labelMatch[2]);
    if (metadataLabels.has(label) || !isUsefulSummary(value, affiliation)) continue;
    if (summaryLabels.has(label)) return value;
    fallbackLines.push(value);
  }

  return fallbackLines.find((line) => isUsefulSummary(line, affiliation)) ?? '简介未载';
}

function cardSummary(character: CharacterRecord): string {
  for (const field of summaryFieldOrder) {
    const value = cleanSummaryText(character[field]);
    if (isUsefulSummary(value, character.affiliation)) return value;
  }

  return summaryFromRawText(character.rawText, character.affiliation);
}

function CharacterCardComponent({ character, version, favorite, onToggleFavorite, onOpen, onPrefetch, routeTarget, portraitVariant, deferImage = false, imageLoading = 'lazy' }: CharacterCardProps) {
  const openLinkRef = useRef<HTMLAnchorElement>(null);
  const prefetchedTriggerRef = useRef<CharacterPrefetchTrigger | null>(null);
  const portraitAsset = characterPortraitAssetFor(character, portraitVariant);
  const imageCandidates = [
    portraitAsset.imageThumb,
    portraitAsset.image,
    character.imageThumb,
    characterImageFor(character, version),
  ]
    .filter((candidate): candidate is string => Boolean(candidate))
    .filter((candidate, index, candidates) => candidates.indexOf(candidate) === index);
  const affiliation = character.affiliation || '宗门/势力未载';
  const summary = cardSummary(character);
  const imageSetKey = `${character.id}:${imageCandidates.join('|')}`;
  const [imageFailureState, setImageFailureState] = useState({ imageSetKey, failedCount: 0 });
  const failedCount = imageFailureState.imageSetKey === imageSetKey ? imageFailureState.failedCount : 0;
  const image = !deferImage ? imageCandidates[failedCount] : undefined;
  const canonicalHref = characterPath(version, character.name);
  const href = routeTarget?.href ?? canonicalHref;
  const displayHref = routeTarget?.displayPath ?? canonicalHref;
  const prefetchKey = `${imageSetKey}:${href}`;
  const prefetchRoute = useCallback((trigger: CharacterPrefetchTrigger) => {
    if (!onPrefetch) return;
    const prefetchedTrigger = prefetchedTriggerRef.current;
    if (prefetchedTrigger === 'intent' || (prefetchedTrigger === 'viewport' && trigger === 'viewport')) return;
    prefetchedTriggerRef.current = trigger;
    onPrefetch(character, trigger);
  }, [character, onPrefetch]);

  useEffect(() => {
    prefetchedTriggerRef.current = null;
  }, [prefetchKey]);

  useEffect(() => {
    const link = openLinkRef.current;
    if (!link || !onPrefetch || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        prefetchRoute('viewport');
        observer.disconnect();
      }
    }, { rootMargin: '25% 0px' });

    observer.observe(link);
    return () => observer.disconnect();
  }, [onPrefetch, prefetchRoute]);

  return (
    <article className="c-character-card" data-testid={`character-card-${character.name}`}>
      <Link
        ref={openLinkRef}
        href={href}
        as={displayHref}
        prefetch={false}
        className="c-character-card__open-btn"
        aria-label={`查看 ${character.name} 详情`}
        onMouseEnter={() => prefetchRoute('intent')}
        onFocus={() => prefetchRoute('intent')}
        onTouchStart={() => prefetchRoute('intent')}
        onClick={(event) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

          event.preventDefault();
          onOpen(character);
        }}
      >
        {image ? <img src={image} alt={character.name} loading={imageLoading} decoding="async" onError={() => setImageFailureState((state) => ({ imageSetKey, failedCount: state.imageSetKey === imageSetKey ? state.failedCount + 1 : 1 }))} /> : <div className="c-text-avatar">{character.name.slice(0, 2)}</div>}
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <h2>{character.name}</h2>
              <CharacterGenderSymbol
                gender={character.gender}
                supportsFemalePortrait={hasFemalePortraitVariant(character)}
              />
            </div>
            <span className="c-character-card__affiliation" title={affiliation}>
              {affiliation}
            </span>
          </div>
          <p>{summary}</p>
          <div className="c-character-card__badges">
            <Badge variant="outline">{character.world}</Badge>
            <Badge variant="outline">{displayRealmLabel(character.realm, character.realmTier)}</Badge>
          </div>
        </div>
      </Link>
      <FavoriteButton
        characterName={character.name}
        favorite={favorite}
        onToggleFavorite={onToggleFavorite}
      />
    </article>
  );
}

export const CharacterCard = memo(CharacterCardComponent);
CharacterCard.displayName = 'CharacterCard';
