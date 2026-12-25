'use client';

import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import {
  localPreviewOverlayCopyStateV1,
  localPreviewOverlayToneV1,
  type LocalPreviewOverlayToneV1,
} from '@daoyuan/previewer/view-model/overlay-summary';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

type MessageTranslator = (key: keyof typeof localPreviewMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewMessages, DEFAULT_LOCALE, key, params);

export type WorkshopPreviewState = WorkshopPreviewContextValue['state'];

type WorkshopPreviewSessionStatus = Readonly<{
  label: string;
  detail: string;
  tone: LocalPreviewOverlayToneV1;
}>;

/** Stable identity of a session statistic; translated labels may change freely, `label` is for display only. */
type WorkshopPreviewHeaderStatId = 'character-card' | 'core' | 'installed' | 'adjustments' | 'locked' | 'remove';

/** One cell of the configuration map's stat line. */
type WorkshopPreviewHeaderStat = Readonly<{
  id: WorkshopPreviewHeaderStatId;
  label: string;
  value: string;
  /** Nothing known yet, or a count at zero. */
  empty: boolean;
}>;

/** No adjustment starts while the session is read-only, checking or busy with the page's own work. */
export function previewMutationDisabled({ readOnly, analysis }: WorkshopPreviewState, busy: boolean): boolean {
  return busy || readOnly || analysis.status === 'checking';
}

/** Auto-resolve, Undo or Reset all has something to act on. */
export function hasPreviewAdjustments({ projection, undoDepth }: WorkshopPreviewState): boolean {
  return projection.capabilities.repair || undoDepth > 0;
}

export function workshopPreviewSessionStatus(
  state: WorkshopPreviewState,
  t: MessageTranslator = englishTranslation,
): WorkshopPreviewSessionStatus {
  if (state.analysis.status === 'verdict') {
    const { overlay } = state.projection;
    const copy = localPreviewOverlayCopyStateV1(overlay, state.analysis);
    return {
      label: state.analysis.verdict === 'invalid'
        ? t("action_required")
        : t("checks_passed"),
      detail: state.analysis.verdict === 'valid-with-warnings'
        ? t(`overlay.${copy}.title`, { count: overlay.items.length })
        : t(`overlay.${copy}.description`),
      tone: localPreviewOverlayToneV1(overlay, state.analysis),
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
  adjustments: number,
  t: MessageTranslator = englishTranslation,
): readonly WorkshopPreviewHeaderStat[] {
  let installed = 0;
  let locked = 0;
  let removed = 0;
  for (const selection of packages) {
    if (selection.actual) installed += 1;
    if (selection.hardPinned) locked += 1;
    if (selection.intent?.operation === 'remove') removed += 1;
  }
  const count = (id: WorkshopPreviewHeaderStatId, label: string, value: number): WorkshopPreviewHeaderStat => (
    { id, label, value: String(value), empty: value === 0 }
  );
  return Object.freeze([
    {
      id: 'character-card',
      label: t("character_card"),
      value: workshopPreviewCardStatus(card, t),
      empty: card === null,
    },
    {
      id: 'core',
      label: t("core"),
      value: card?.coreVersion ? `v${card.coreVersion}` : t("unconfirmed"),
      empty: !card?.coreVersion,
    },
    count('installed', t("installed"), installed),
    count('adjustments', t("adjustments_217"), adjustments),
    count('locked', t("locked"), locked),
    count('remove', t("remove"), removed),
  ]);
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations';
}
