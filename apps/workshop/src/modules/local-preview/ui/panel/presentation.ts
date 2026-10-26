'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';


import {
  localPreviewOverlayCopyStateV1,
  type LocalPreviewOverlayToneV1,
} from '@/modules/local-preview/view-model';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import type { LocalPreviewGraphHeaderStatId } from '@/modules/local-preview/ui/components/LocalPreviewGraph';

type MessageTranslator = (key: keyof typeof localPreviewMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewMessages, DEFAULT_LOCALE, key, params);

export type WorkshopPreviewState = WorkshopPreviewContextValue['state'];

type WorkshopPreviewSessionStatus = Readonly<{
  label: string;
  detail: string;
  tone: LocalPreviewOverlayToneV1;
}>;

/**
 * Stable identity of a session statistic. The renderer owns the vocabulary because it owns the id-to-glyph
 * table, and module boundaries only allow panel -> components; this alias keeps call sites readable. Translated
 * labels may change freely without changing the icon; `label` is for display and accessible naming only.
 */
type WorkshopPreviewHeaderStatId = LocalPreviewGraphHeaderStatId;

type WorkshopPreviewHeaderStat = Readonly<{
  id: WorkshopPreviewHeaderStatId;
  label: string;
  value: string;
  /** Character card and core identify the session; the four counters report its state. */
  emphasis: 'identity' | 'count';
}>;

export function workshopPreviewSessionStatus(
  state: WorkshopPreviewState,
  t: MessageTranslator = englishTranslation,
): WorkshopPreviewSessionStatus {
  if (state.analysis.status === 'verdict') {
    const { overlay, graph } = state.projection;
    const copy = localPreviewOverlayCopyStateV1(overlay, graph.verdict);
    return {
      label: state.analysis.verdict === 'invalid'
        ? t("action_required")
        : t("checks_passed"),
      detail: state.analysis.verdict === 'valid-with-warnings'
        ? t(`overlay.${copy}.title`, { count: overlay.items.length })
        : t(`overlay.${copy}.description`),
      tone: state.analysis.verdict === 'invalid'
        ? 'danger'
        : state.analysis.verdict === 'valid-with-warnings' ? 'warning' : 'success',
    };
  }
  return {
    label: t(`overlay.${state.analysis.reason}.title`),
    detail: t(`overlay.${state.analysis.reason}.description`),
    tone: 'neutral',
  };
}

function workshopPreviewCardStatus(card: WorkshopPreviewState['card'], t: MessageTranslator = englishTranslation): string {
  if (!card) return t("not_selected");
  if (card.status === 'exact') return t("loaded");
  if (card.status === 'unsupported-card') return t("full_checks_are_not_supported_yet");
  return t("character_card_loaded");
}

export function workshopPreviewHeaderStats(
  card: WorkshopPreviewState['card'],
  packages: WorkshopPreviewState['projection']['packages'],
  t: MessageTranslator = englishTranslation,
): readonly WorkshopPreviewHeaderStat[] {
  let installed = 0;
  let adjustments = 0;
  let locked = 0;
  let removed = 0;
  for (const selection of packages) {
    if (selection.actual) installed += 1;
    if (selection.intent !== null) adjustments += 1;
    if (selection.hardPinned) locked += 1;
    if (selection.intent?.operation === 'remove') removed += 1;
  }
  return Object.freeze([
    {
      id: 'character-card',
      label: t("character_card"),
      value: workshopPreviewCardStatus(card, t),
      emphasis: 'identity',
    },
    {
      id: 'core',
      label: t("core"),
      value: card?.coreVersion ? `v${card.coreVersion}` : t("unconfirmed"),
      emphasis: 'identity',
    },
    { id: 'installed', label: t("installed"), value: String(installed), emphasis: 'count' },
    { id: 'adjustments', label: t("adjustments_217"), value: String(adjustments), emphasis: 'count' },
    { id: 'locked', label: t("locked"), value: String(locked), emphasis: 'count' },
    { id: 'remove', label: t("remove"), value: String(removed), emphasis: 'count' },
  ]);
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations';
}
