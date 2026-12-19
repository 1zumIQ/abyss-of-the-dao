'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { folderDisplayPath, type ImageGroup } from './image-library';
import { messages } from './messages';
import type { useFolderFold } from './use-folder-fold';

export interface ImageFolderGroupsProps {
  fold: ReturnType<typeof useFolderFold>;
  groups: readonly ImageGroup[];
  /** Extra control in a group's header cell, such as select mode's select-all box. */
  headExtra?: (group: ImageGroup) => ReactNode;
  /** Groups showing every image instead of the first `perGroup`. */
  openGroups: ReadonlySet<string>;
  onToggleOpen: (key: string) => void;
  perGroup: number;
  renderTile: (asset: WorkshopAuthoringAssetDescriptorV1) => ReactNode;
}

/** The images a group shows: none while folded, every one once opened, else the first `perGroup`. */
export function shownGroupImages(
  group: ImageGroup,
  collapsed: boolean,
  expanded: boolean,
  perGroup: number,
): readonly WorkshopAuthoringAssetDescriptorV1[] {
  if (collapsed) return [];
  return expanded ? group.images : group.images.slice(0, perGroup);
}

/**
 * Images in folder groups on one grid. Each group starts with a header cell that folds the group in
 * place; a long group shows its first images and a cell for the rest.
 */
export function ImageFolderGroups({
  fold,
  groups,
  headExtra,
  openGroups,
  onToggleOpen,
  perGroup,
  renderTile,
}: ImageFolderGroupsProps) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-groups">
      {groups.map((group) => {
        const state = fold.group(group.key);
        const path = folderDisplayPath(group.key);
        const name = path.split('/').at(-1) ?? group.key;
        const expanded = openGroups.has(group.key);
        const shown = shownGroupImages(group, state.collapsed, expanded, perGroup);
        const hasRest = !state.collapsed && group.images.length > perGroup;
        return (
          <section key={group.key} className={state.className} aria-label={path}>
            <h5 className="c-group__head">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="c-group__toggle"
                    aria-expanded={!state.collapsed}
                    aria-label={translateCopy(state.collapsed ? 'imagegroups.expand' : 'imagegroups.collapse', { folder: path })}
                    onClick={state.onToggle}
                    onKeyDown={state.onKeyDown}
                  >
                    <span className="c-group__chev" aria-hidden="true"><ChevronDown /></span>
                    <span className="c-group__name">{name}</span>
                    <small>{group.images.length}</small>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <span className="c-picker__tip">
                    <b>{name}</b>
                    <code>{path}</code>
                    <span>{translateCopy(state.collapsed ? 'imagegroups.unfoldHint' : 'imagegroups.foldHint')}</span>
                  </span>
                </TooltipContent>
              </Tooltip>
              {headExtra?.(group)}
            </h5>
            <div className="c-group__tiles">
              {shown.map((asset) => <div key={asset.assetId} className="c-assets-cell">{renderTile(asset)}</div>)}
              {hasRest ? (
                <button
                  type="button"
                  className="c-group__more"
                  aria-label={expanded
                    ? translateCopy('imagegroups.showFewer')
                    : translateCopy('imagegroups.showAll', { count: group.images.length })}
                  onClick={() => onToggleOpen(group.key)}
                >
                  {expanded
                    ? translateCopy('imagegroups.showLess')
                    : translateCopy('imagegroups.more', { count: group.images.length - perGroup })}
                </button>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
