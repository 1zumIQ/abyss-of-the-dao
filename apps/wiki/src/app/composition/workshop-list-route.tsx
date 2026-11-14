import 'server-only';

import type { Metadata } from 'next';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';

/** Route params of `/characters/workshop` and `/lore/workshop`. */
export type WorkshopListRouteParams = { locale: string };

export async function workshopListRouteMetadata(
  params: Promise<WorkshopListRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  return locale ? workshopListMetadata(kind, locale) : {};
}
