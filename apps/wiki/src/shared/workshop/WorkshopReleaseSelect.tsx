'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@daoyuan/ui/dropdown-menu';

import { messages } from './messages';
import type { WorkshopReleaseChoice } from './useWorkshopEntryRelease';

/**
 * The package release a Workshop entry is shown as: a menu of the releases
 * the Wiki has a document of it from, or a plain tag while there is one.
 */
export function WorkshopReleaseSelect({
  release,
  className,
  staticClassName,
}: {
  release: WorkshopReleaseChoice;
  className?: string;
  /** Added to the tag that stands in for the menu when there is nothing to choose. */
  staticClassName?: string;
}) {
  const t = useTranslations(messages);
  const label = t('workshopRelease', { p0: release.selected });
  if (release.versions.length < 2) {
    return <span className={cn(className, staticClassName)}><span className="tabular-nums">{label}</span></span>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t('packageRelease')}
          aria-busy={release.pending !== null || undefined}
          variant="outline"
          size="sm"
          className={className}
        >
          <span className="tabular-nums">{label}</span>
          <ChevronDown aria-hidden="true" className="opacity-70 transition-transform duration-150 in-aria-expanded:rotate-180 motion-reduce:transition-none" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={12} aria-label={t('packageRelease')} className="w-44">
        <DropdownMenuRadioGroup value={release.pending ?? release.selected} onValueChange={release.select}>
          {release.versions.map((version, index) => (
            <DropdownMenuRadioItem key={version} value={version} aria-label={version}>
              <span className="tabular-nums">{version}</span>
              {index === 0 ? <span className="ml-auto text-xs text-muted-foreground">{t('latestRelease')}</span> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
