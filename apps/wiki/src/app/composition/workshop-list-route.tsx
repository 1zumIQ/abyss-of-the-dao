import 'server-only';

import type { Metadata } from 'next';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Route params of `/characters/workshop` and `/lore/workshop`. */
export type WorkshopListRouteParams = { locale: string };

export function workshopListRouteMetadata(
  params: Promise<WorkshopListRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    return locale ? workshopListMetadata(kind, locale) : {};
  }));
}
