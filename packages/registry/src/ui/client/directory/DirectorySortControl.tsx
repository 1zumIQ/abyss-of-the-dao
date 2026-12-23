'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import * as Effect from 'effect/Effect';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Clock3, Download, RotateCw, Shuffle, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { IconSwap } from '@daoyuan/ui/icon-swap';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipDetails, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { useMediaQuery } from '@daoyuan/ui/use-media-query';

import {
  needsCompleteDirectory,
  publicDirectorySorts,
  type PublicDirectorySort,
} from '@daoyuan/registry/domain/directory-sort';

import { DIRECTORY_RANKING_FAILURES, type DirectoryRanking } from './use-directory-ranking';

type DirectorySortOption = Readonly<{ label: keyof typeof registryMessages.en; hint: keyof typeof registryMessages.en; Icon: LucideIcon }>;

/**
 * Icon-only sort controls retain accessible labels and hints. publicDirectorySorts determines order and count,
 * while the keyed Record catches missing labels at compile time.
 */
const DIRECTORY_SORT_OPTIONS = {
  latest: { label: "sort_by_publication_date", hint: "newest_releases_first", Icon: Clock3 },
  random: { label: "random_sort", hint: "shuffle_directory_order", Icon: Shuffle },
  downloads: { label: "sort_by_downloads", hint: "highest_download_counts_first", Icon: Download },
} satisfies Record<PublicDirectorySort, DirectorySortOption>;

const SETTLED: DirectoryRanking = { state: 'settled', failure: null };
const ANNOUNCED_TIP_MS = 5_000;

/**
 * The directory's sort segments. The download option also carries its ranking's state: when a chosen ranking
 * cannot take effect, its gold pill turns to an outlined warning that holds the recovery action, and a tooltip
 * gives the reason. The phone menu has no tooltip; the status line under the page title carries the words there.
 */
export function DirectorySortControl({
  sort,
  onSortChange,
  downloadsDisabled = false,
  downloadsHint,
  ranking = SETTLED,
  mobile = false,
}: Readonly<{
  sort: PublicDirectorySort;
  onSortChange: (sort: PublicDirectorySort) => void;
  /** The download sort cannot be chosen yet. A chosen one stays enabled so its state can be read. */
  downloadsDisabled?: boolean;
  /** Alternative hint while download counts are loading, such as full-directory readiness. */
  downloadsHint?: string;
  ranking?: DirectoryRanking;
  mobile?: boolean;
}>) {
  const t = useTranslations(registryMessages);
  const activeIndex = Math.max(0, publicDirectorySorts.indexOf(sort));
  const failure = ranking.failure === null ? null : DIRECTORY_RANKING_FAILURES[ranking.failure];
  const blocked = sort === 'downloads' && failure !== null;
  const retrying = ranking.state === 'retrying';
  const { onRecover } = ranking;

  // `announced` is the tooltip opening by itself, once, when the chosen ranking fails.
  const [tip, setTip] = useState<'closed' | 'announced' | 'open'>('closed');
  const [announced, setAnnounced] = useState(false);
  if (blocked !== announced) {
    setAnnounced(blocked);
    setTip(blocked ? 'announced' : 'closed');
  }
  useScopedEffect(() => (tip === 'announced'
    ? Effect.sleep(ANNOUNCED_TIP_MS).pipe(Effect.andThen(Effect.sync(() => setTip('closed'))))
    : undefined), [tip]);
  // This control is hidden on phones, where a tooltip would have nothing to point at.
  const phone = useMediaQuery('(max-width: 40rem)', false);
  const openTip = () => setTip('open');
  const closeTip = () => setTip('closed');

  // The action leaves once the ranking recovers; focus it still held returns to the option it belonged to.
  const downloadsRef = useRef<HTMLButtonElement>(null);
  const actionFocused = useRef(false);
  useEffect(() => {
    if (blocked || !actionFocused.current) return;
    actionFocused.current = false;
    downloadsRef.current?.focus();
  }, [blocked]);

  const downloadsIcon = (
    <>
      {ranking.state === 'loading' ? <LoadingIcon /> : (
        <IconSwap
          current={ranking.state === 'recovered' ? 'sorted' : 'sort'}
          icons={{ sort: <Download />, sorted: <Check /> }}
        />
      )}
      {failure ? <span className="c-directory-sort__mark" aria-hidden="true"><TriangleAlert /></span> : null}
    </>
  );

  return (
    <div
      className={`c-icon-segment c-directory-sort c-directory-sort--${mobile ? 'mobile' : 'desktop'} c-app-entrance__segments`}
      data-ranking={blocked ? ranking.state : undefined}
      style={{
        '--sort-control-count': publicDirectorySorts.length,
        '--sort-control-index': activeIndex,
        /* Follows the scope capsule when both share the list-controls entrance. */
        '--app-entrance-segment-index': 1,
      } as CSSProperties}
      onMouseLeave={closeTip}
    >
      <ToggleGroup
        type="single"
        value={sort}
        aria-label={t("directory_sort")}
        className="c-directory-sort__group"
        onValueChange={(value) => {
          const next = publicDirectorySorts.find((candidate) => candidate === value);
          if (next) onSortChange(next);
        }}
      >
        {publicDirectorySorts.map((value) => {
          const { label, hint, Icon } = DIRECTORY_SORT_OPTIONS[value];
          // Only the complete-directory sort can be unavailable.
          const disabled = needsCompleteDirectory(value) && downloadsDisabled && value !== sort;
          const option = {
            value,
            className: 'c-icon-segment__option',
            'aria-label': t(label),
            title: disabled ? downloadsHint ?? t(hint) : t(hint),
            disabled,
          };
          if (value !== 'downloads') {
            return <ToggleGroupItem key={value} {...option}><Icon aria-hidden="true" /></ToggleGroupItem>;
          }
          if (mobile) return <ToggleGroupItem key={value} {...option} ref={downloadsRef}>{downloadsIcon}</ToggleGroupItem>;
          return (
            <TooltipProvider key={value}>
              <Tooltip
                open={failure !== null && !disabled && !phone && tip !== 'closed'}
                onOpenChange={(open) => setTip(open && failure !== null ? 'open' : 'closed')}
                disableHoverableContent
              >
                {/* The trigger is the inner element so the toggle's own data-state wins over the tooltip's. */}
                <ToggleGroupItem
                  {...option}
                  ref={downloadsRef}
                  asChild
                  title={failure && !disabled ? undefined : option.title}
                  onClick={(event) => {
                    if (!blocked) return;
                    // Keeps the tooltip's own click handler from closing what a tap just asked to read.
                    event.preventDefault();
                    openTip();
                  }}
                >
                  <TooltipTrigger>{downloadsIcon}</TooltipTrigger>
                </ToggleGroupItem>
                {failure ? (
                  <TooltipContent side="bottom">
                    <TooltipDetails title={t(retrying ? 'loading_download_counts' : failure.title)}>
                      {t(blocked ? failure.detail : 'choose_this_sort_to_retry')}
                    </TooltipDetails>
                  </TooltipContent>
                ) : null}
              </Tooltip>
            </TooltipProvider>
          );
        })}
      </ToggleGroup>
      {blocked && onRecover ? (
        <span className="c-directory-sort__slot" onMouseEnter={openTip}>
          <button
            type="button"
            className="c-directory-sort__action"
            // Stays focusable while it waits, so a keyboard retry does not lose its place.
            aria-disabled={retrying || undefined}
            onBlur={() => {
              actionFocused.current = false;
              closeTip();
            }}
            onClick={() => {
              openTip();
              if (!retrying) onRecover();
            }}
            onFocus={() => {
              actionFocused.current = true;
              openTip();
            }}
          >
            {retrying ? <LoadingIcon /> : <RotateCw aria-hidden="true" />}
            {t(failure.action)}
          </button>
        </span>
      ) : null}
    </div>
  );
}
