import { BookOpen, History, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { catalogListPath } from '@/shared/routing/catalog-list-path';
import { fortuneIndexPath } from '@daoyuan/content/fortune/routes';

export type WikiMainSection = 'character' | 'lore' | 'fortune' | 'rankings' | 'changelog';

export type WikiMainNavigationItem = Readonly<{ section: WikiMainSection; icon: LucideIcon; href: string }>;

/**
 * The Wiki's main sections in order, for each navigation to select and label.
 * Characters and Lore stay in the reader's catalog: a game version's, or the
 * Workshop's, which is no version (null). Only a version has fortunes, so they
 * lead to `readerVersion`.
 */
export function wikiMainNavigation(
  catalogVersion: VersionKey | null,
  readerVersion: VersionKey,
): readonly WikiMainNavigationItem[] {
  return [
    { section: 'character', icon: Users, href: catalogListPath('character', catalogVersion) },
    { section: 'lore', icon: BookOpen, href: catalogListPath('lore', catalogVersion) },
    { section: 'fortune', icon: Sparkles, href: fortuneIndexPath(readerVersion) },
    { section: 'rankings', icon: Trophy, href: '/applause/rankings' },
    { section: 'changelog', icon: History, href: '/changelog' },
  ];
}
