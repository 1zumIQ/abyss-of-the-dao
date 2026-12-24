'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { characterAffiliations } from '@daoyuan/content/character/domain';
import { useTranslations } from '@daoyuan/i18n/react';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import type { GalleryCharacter } from '@/features/gallery/gallery';
import { messages } from './messages';

function WorldMapLoading() {
  const t = useTranslations(messages);
  return <p role="status" className="c-world-map-dialog__status">{t('loadingWorldMap')}</p>;
}

// The map and its artwork load when a reader opens it.
const WorldMap = dynamic(() => import('@daoyuan/world-map/ui'), { ssr: false, loading: WorldMapLoading });

export function WorldMapEntry({ selected, onOpen }: { selected: ReadonlySet<string>; onOpen: () => void }) {
  const t = useTranslations(messages);
  return (
    <button type="button" className="c-world-map-entry" data-active={selected.size > 0} onClick={onOpen}>
      <span className="c-world-map-entry__image c-world-map-thumbnail" aria-hidden="true" />
      <span className="c-world-map-entry__label">
        <strong><MapIcon aria-hidden="true" />{t('worldMap')}</strong>
        <span>{selected.size > 0 ? t('worldMapSelection', { p0: selected.size }) : t('worldMapHint')}</span>
      </span>
    </button>
  );
}

type WorldMapDialogProps = Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  characters: readonly GalleryCharacter[];
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  resultCount: number;
}>;

export function WorldMapDialog({ open, onOpenChange, characters, ...selection }: WorldMapDialogProps) {
  const t = useTranslations(messages);
  const placed = useMemo(
    () => characters.map((character) => ({ name: character.name, affiliations: characterAffiliations(character) })),
    [characters],
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="c-world-map-dialog" aria-describedby={undefined}>
        <DialogTitle className="sr-only">{t('worldMap')}</DialogTitle>
        <WorldMap characters={placed} onDone={() => onOpenChange(false)} {...selection} />
      </DialogContent>
    </Dialog>
  );
}
