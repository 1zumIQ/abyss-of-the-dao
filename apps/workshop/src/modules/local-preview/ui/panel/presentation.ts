import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';


import {
  localPreviewOverlayCopyStateV1,
  type LocalPreviewOverlayToneV1,
} from '@/modules/local-preview/ui/view-model';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

type MessageTranslator = (key: keyof typeof localPreviewMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewMessages, DEFAULT_LOCALE, key, params);

export type WorkshopPreviewState = WorkshopPreviewContextValue['state'];

export type WorkshopPreviewSessionStatus = Readonly<{
  label: string;
  detail: string;
  tone: LocalPreviewOverlayToneV1;
}>;

export type WorkshopPreviewHeaderStat = Readonly<{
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

export function workshopPreviewCardStatus(state: WorkshopPreviewState, t: MessageTranslator = englishTranslation): string {
  if (!state.card) return t("not_selected");
  if (state.card.status === 'exact') return t("loaded");
  if (state.card.status === 'unsupported-card') return t("full_checks_are_not_supported_yet");
  return t("character_card_loaded");
}

export function workshopPreviewHeaderStats(
  state: WorkshopPreviewState,
  t: MessageTranslator = englishTranslation,
): readonly WorkshopPreviewHeaderStat[] {
  let installed = 0;
  let adjustments = 0;
  let locked = 0;
  let removed = 0;
  for (const selection of state.projection.packages) {
    if (selection.actual) installed += 1;
    if (selection.intent !== null) adjustments += 1;
    if (selection.hardPinned) locked += 1;
    if (selection.intent?.operation === 'remove') removed += 1;
  }
  return Object.freeze([
    { label: t("character_card"), value: workshopPreviewCardStatus(state, t), emphasis: 'identity' },
    {
      label: t("core"),
      value: state.card?.coreVersion ? `v${state.card.coreVersion}` : t("unconfirmed"),
      emphasis: 'identity',
    },
    { label: t("installed"), value: String(installed), emphasis: 'count' },
    { label: t("adjustments_217"), value: String(adjustments), emphasis: 'count' },
    { label: t("locked"), value: String(locked), emphasis: 'count' },
    { label: t("remove"), value: String(removed), emphasis: 'count' },
  ]);
}

export function isWorkshopConfigurationPath(pathname: string): boolean {
  return pathname === '/workshop/configurations';
}
