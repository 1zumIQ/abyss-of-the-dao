'use client';

import { PageLink } from '@daoyuan/ui/page-link';
import { ChevronDown, History, ImageIcon, Package } from 'lucide-react';
import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER, type VersionKey } from '@daoyuan/content/versioning';
import { useWorkshopWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { Button } from '@daoyuan/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@daoyuan/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@daoyuan/ui/dropdown-menu';

const messages = defineMessages({
  en: { versions: 'Game versions', community: 'Community', history: 'Older versions', latest: 'Latest', current: 'Current', workshop: 'Workshop characters' },
  zh: { versions: '游戏版本', community: '社区', history: '历史版本', latest: '最新', current: '当前', workshop: '工坊人物' },
});

type VersionChoiceProps = {
  /** The chosen version; null while the Workshop gallery is shown. */
  version: VersionKey | null;
  onVersionChange: (value: VersionKey) => void;
  availableVersions?: readonly VersionKey[];
};

function VersionMenuItems({ version, onVersionChange, availableVersions }: VersionChoiceProps) {
  const t = useTranslations(messages);
  const recent = VERSION_SELECTOR_ORDER.slice(0, 3);
  const visible = VERSION_SELECTOR_ORDER.filter((item) => recent.includes(item) || item === version);
  const older = VERSION_SELECTOR_ORDER.filter((item) => !visible.includes(item));

  function renderVersion(item: VersionKey) {
    return (
      <DropdownMenuRadioItem key={item} value={item} aria-label={VERSION_LABELS[item]} disabled={availableVersions ? !availableVersions.includes(item) : false}>
        <span className="tabular-nums">{VERSION_LABELS[item]}</span>
        {item === version || item === VERSION_SELECTOR_ORDER[0] ? (
          <span className="ml-auto text-xs text-muted-foreground">{t(item === version ? 'current' : 'latest')}</span>
        ) : null}
      </DropdownMenuRadioItem>
    );
  }

  return (
    <DropdownMenuRadioGroup value={version ?? ''} onValueChange={(value) => onVersionChange(value as VersionKey)}>
      <DropdownMenuLabel>{t('versions')}</DropdownMenuLabel>
      {visible.map(renderVersion)}
      {older.length > 0 ? (
        <Collapsible className="mt-1 border-t border-border pt-1">
          <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
            <CollapsibleTrigger className="group w-full text-muted-foreground">
              <History aria-hidden="true" />
              <span>{t('history')}</span>
              <span className="ml-auto text-xs tabular-nums">{older.length}</span>
              <ChevronDown aria-hidden="true" className="transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
            </CollapsibleTrigger>
          </DropdownMenuItem>
          <CollapsibleContent>{older.map(renderVersion)}</CollapsibleContent>
        </Collapsible>
      ) : null}
    </DropdownMenuRadioGroup>
  );
}

/** The Workshop gallery beside the game versions: a link, outside the version choice, current while it is shown. */
function WorkshopGalleryItem({ current }: { current: boolean }) {
  const t = useTranslations(messages);
  const visible = useWorkshopWikiVisibility();
  if (!visible) return null;
  return (
    <div className="mt-1 border-t border-border pt-1">
      <DropdownMenuLabel>{t('community')}</DropdownMenuLabel>
      <DropdownMenuItem asChild>
        <PageLink href={workshopListPath('character')} aria-current={current ? 'page' : undefined}>
          <Package aria-hidden="true" />
          <span>{t('workshop')}</span>
          {current ? <span className="ml-auto text-xs text-muted-foreground">{t('current')}</span> : null}
        </PageLink>
      </DropdownMenuItem>
    </div>
  );
}

/** What a gallery's trigger names: its version, or the Workshop gallery. */
function useGalleryChoiceLabel(version: VersionKey | null): string {
  const t = useTranslations(messages);
  return version === null ? t('workshop') : VERSION_LABELS[version];
}

export function VersionMenuGroup({ label, version, onVersionChange }: Pick<VersionChoiceProps, 'version' | 'onVersionChange'> & { label: string }) {
  const choiceLabel = useGalleryChoiceLabel(version);
  return (
    <Collapsible>
      <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
        <CollapsibleTrigger className="group w-full">
          <ImageIcon aria-hidden="true" className="text-primary" />
          <span>{label}</span>
          <span className="ml-auto tabular-nums text-muted-foreground">{choiceLabel}</span>
          <ChevronDown aria-hidden="true" className="text-primary transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
        </CollapsibleTrigger>
      </DropdownMenuItem>
      <CollapsibleContent className="ml-3 border-l border-border pl-2">
        <VersionMenuItems version={version} onVersionChange={onVersionChange} />
        <WorkshopGalleryItem current={version === null} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function VersionSelect({
  version,
  onVersionChange,
  availableVersions,
  label,
  id,
  labelledBy,
  className,
  offersWorkshop = false,
}: VersionChoiceProps & {
  label: string;
  id?: string;
  labelledBy?: string;
  className?: string;
  /** Whether the menu also offers the Workshop gallery, as the gallery's own version control does. */
  offersWorkshop?: boolean;
}) {
  const choiceLabel = useGalleryChoiceLabel(version);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id={id} aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} variant="outline" size="sm" className={className}>
          <span className="tabular-nums">{choiceLabel}</span>
          <ChevronDown aria-hidden="true" className="opacity-70 transition-transform duration-150 in-aria-expanded:rotate-180 motion-reduce:transition-none" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={12} aria-label={label} className="w-44">
        <VersionMenuItems version={version} onVersionChange={onVersionChange} availableVersions={availableVersions} />
        {offersWorkshop ? <WorkshopGalleryItem current={version === null} /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
